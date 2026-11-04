import { useMemo, useRef, type JSX } from 'react';
import {
  Box, HStack, Text, Icon, Checkbox, SimpleGrid,
} from '@chakra-ui/react';
import { BarChart3 } from 'lucide-react';
import { useColorMode } from '@/hooks/useColorMode';
import { usePersistentState } from '@/hooks/usePersistentState';
import { seriesColor } from '@/theme/chartColors';
import {
  HistogramChart, type ChartExporter, type ChartFormat,
} from '@/components/results/HistogramChart';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import type { ZipEntry } from '@/utils/zip';
import {
  METRICS, buildBins, collectValues, lastEdge, toChartRows,
  type ProfessorRow, type Series,
} from '@/utils/histograms';
import { normalizeCategory } from '@/utils/professorCategories';

/** Column of the professor rows holding the alias the exclusion filter reads */
const ALIAS_COLUMN = 'Professor';

/** Column of the professor rows holding the category the run compared */
const CATEGORY_COLUMN = 'Categoria';

const CHART_FORMATS: { value: ChartFormat; label: string }[] = [
  { value: 'png', label: 'PNG' },
  { value: 'svg', label: 'SVG' },
];

export interface ChartSource {
  /** Legend entry. A single source is unlabelled, so any name will do. */
  name: string;
  rows: ProfessorRow[];
  /** Column this source keeps a metric under, by `MetricSpec.id` */
  columnFor: (metricId: string) => string;
}

interface DistributionChartsProps {
  sources: ChartSource[];
  /**
   * The categories the run left out of the objectives, as the API reported
   * them. Null for a result stored before the API reported them, which leaves
   * nothing to filter by.
   */
  excludedCategories: string[] | null;
  /** Keeps each page's exclusion choice separate */
  storageKey: string;
}

/**
 * The four professor distributions, side by side
 *
 * Above the tables because it answers what they only support: whether a
 * solution spreads load evenly, or buys a good total off a few professors
 */
export function DistributionCharts({
  sources,
  excludedCategories,
  storageKey,
}: DistributionChartsProps): JSX.Element | null {
  const { resolved } = useColorMode();

  // A new key, not the old `_exclude_categories`: the flag now means the
  // opposite, so a session carrying the stored one over would read it inverted.
  const [showExcluded, setShowExcluded] = usePersistentState<boolean>(
    `${storageKey}_show_excluded_categories`,
    false
  );

  const excluded: string[] = useMemo(
    () => (excludedCategories ?? []).map(normalizeCategory),
    [excludedCategories]
  );

  // The excluded list and each professor's category both come with the result,
  // never from the sheets, so editing either after a run cannot move the chart
  // away from the objectives it shows.
  const skipped = useMemo(() => {
    const aliases = new Set<string>();
    if (showExcluded) return aliases;
    for (const source of sources) {
      for (const row of source.rows) {
        if (excluded.includes(normalizeCategory(row[CATEGORY_COLUMN]))) {
          aliases.add(String(row[ALIAS_COLUMN] ?? ''));
        }
      }
    }
    return aliases;
  }, [showExcluded, excluded, sources]);

  const charts = useMemo(
    () =>
      METRICS.map(metric => {
        const series: Series[] = sources.map(source => ({
          name: source.name,
          ...collectValues(
            source.rows,
            source.columnFor(metric.id),
            ALIAS_COLUMN,
            skipped,
            metric.addsPreAndPds
              ? [source.columnFor('preassigned'), source.columnFor('pds')]
              : []
          ),
        }));
        const bins = buildBins(series, metric.cap);
        return {
          metric,
          rows: toChartRows(bins, series.map(s => s.name), metric.continuous),
          lastEdge: lastEdge(bins, metric.continuous),
        };
      }),
    [sources, skipped]
  );

  const exporters = useRef<Record<string, ChartExporter | null>>({});

  // In METRICS order, so the archive lists the charts as the panel does.
  const collectCharts = async (format: ChartFormat): Promise<ZipEntry[]> => {
    const entries: ZipEntry[] = [];
    for (const { metric, rows } of charts) {
      const exporter = exporters.current[metric.id];
      if (!exporter || !rows.length) continue;
      const { filename, blob } = await exporter.render(format);
      entries.push({ name: filename, data: blob });
    }
    if (!entries.length) throw new Error('Nenhum gráfico tem dados para exportar.');
    return entries;
  };

  if (!sources.length) return null;

  const seriesNames = sources.map(s => s.name);

  return (
    <Box
      bg="bg.subtle"
      border="1px solid"
      borderColor="border"
      borderRadius="lg"
      overflow="hidden"
    >
      <HStack
        justify="space-between"
        px={4}
        py={3}
        borderBottom="1px solid"
        borderColor="border"
        flexWrap="wrap"
        gap={3}
      >
        <HStack gap={2.5}>
          <Icon as={BarChart3} boxSize={4} color="fg.muted" />
          <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wider" color="fg.label" fontWeight="label">
            Histogramas
          </Text>
        </HStack>

        <HStack gap={4} flexWrap="wrap">
          {excluded.length > 0 && (
            <Checkbox.Root
              size="sm"
              checked={showExcluded}
              onCheckedChange={(details) => setShowExcluded(details.checked === true)}
            >
              <Checkbox.HiddenInput />
              <Checkbox.Control />
              <Checkbox.Label fontSize="xs" color="fg.muted" fontWeight="500">
                Mostrar categorias excluídas
              </Checkbox.Label>
            </Checkbox.Root>
          )}
          <ExportAllMenu
            formats={CHART_FORMATS}
            archiveName="histogramas"
            collect={collectCharts}
            disabled={charts.every(chart => !chart.rows.length)}
          />
        </HStack>
      </HStack>

      {seriesNames.length > 1 && (
        <HStack gap={4} flexWrap="wrap" px={4} pt={3}>
          {seriesNames.map((name, idx) => (
            <HStack key={name} gap={2} minW={0} align="center">
              <Box boxSize="10px" borderRadius="2px" bg={seriesColor(resolved, idx)} flexShrink={0} />
              <Text fontSize="xs" overflowWrap="anywhere">{name}</Text>
            </HStack>
          ))}
        </HStack>
      )}

      <SimpleGrid columns={{ base: 1, xl: 2 }} gap={4} p={4}>
        {charts.map(({ metric, rows, lastEdge: edge }) => (
          <HistogramChart
            key={metric.id}
            title={metric.title}
            caption={metric.caption}
            axisLabel={metric.axisLabel}
            rows={rows}
            seriesNames={seriesNames}
            lastEdge={edge}
            continuous={metric.continuous}
            addsPreAndPds={metric.addsPreAndPds}
            exportRef={(handle: ChartExporter | null) => { exporters.current[metric.id] = handle; }}
          />
        ))}
      </SimpleGrid>
    </Box>
  );
}
