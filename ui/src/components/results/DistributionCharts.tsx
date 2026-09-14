import { useMemo, type JSX } from 'react';
import {
  Box, HStack, Text, Icon, Checkbox, SimpleGrid,
} from '@chakra-ui/react';
import { BarChart3 } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { HistogramChart } from '@/components/results/HistogramChart';
import {
  METRICS, buildBins, collectValues, lastEdge, toChartRows,
  type ProfessorRow, type Series,
} from '@/utils/histograms';
import { categoryLabel, excludedAliases } from '@/utils/professorCategories';

/** Column of the professor rows holding the alias the exclusion filter reads */
const ALIAS_COLUMN = 'Professor';

export interface ChartSource {
  /** Legend entry. A single source is unlabelled, so any name will do. */
  name: string;
  rows: ProfessorRow[];
  /** Column this source keeps a metric under, by `MetricSpec.id` */
  columnFor: (metricId: string) => string;
}

interface DistributionChartsProps {
  sources: ChartSource[];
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
  storageKey,
}: DistributionChartsProps): JSX.Element | null {
  const [excludeCategories, setExcludeCategories] = usePersistentState<boolean>(
    `${storageKey}_exclude_categories`,
    true
  );
  const { professors, excludedCategories } = useData();

  // The report rows carry no category, so it comes from the loaded sheets: edit
  // them after a run and the chart can disagree with the objectives it shows
  const skipped = useMemo(
    () => excludeCategories
      ? excludedAliases(professors, excludedCategories)
      : new Set<string>(),
    [excludeCategories, professors, excludedCategories]
  );

  const charts = useMemo(
    () =>
      METRICS.map(metric => {
        const series: Series[] = sources.map(source => ({
          name: source.name,
          values: collectValues(
            source.rows,
            source.columnFor(metric.id),
            ALIAS_COLUMN,
            skipped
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
          <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
            Histograms
          </Text>
        </HStack>

        {excludedCategories.length > 0 && (
          <Checkbox.Root
            size="sm"
            checked={excludeCategories}
            onCheckedChange={(details) => setExcludeCategories(details.checked === true)}
          >
            <Checkbox.HiddenInput />
            <Checkbox.Control />
            <Checkbox.Label fontSize="xs" color="fg.muted" fontWeight="500">
              Exclude categories left out of the objectives
              ({excludedCategories.map(categoryLabel).join(', ')})
            </Checkbox.Label>
          </Checkbox.Root>
        )}
      </HStack>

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
          />
        ))}
      </SimpleGrid>
    </Box>
  );
}
