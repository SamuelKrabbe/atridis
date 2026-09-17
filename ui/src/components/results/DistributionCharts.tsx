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
import { categoryLabel, normalizeCategory } from '@/utils/professorCategories';

/** Column of the professor rows holding the alias the exclusion filter reads */
const ALIAS_COLUMN = 'Professor';

/** Column of the professor rows holding the category the run compared */
const CATEGORY_COLUMN = 'Category';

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
  // A new key, not the old `_exclude_categories`: the flag now means the
  // opposite, so a session carrying the stored one over would read it inverted.
  const [showExcluded, setShowExcluded] = usePersistentState<boolean>(
    `${storageKey}_show_excluded_categories`,
    false
  );
  const { categories } = useData();

  const excluded: string[] = useMemo(
    () => (excludedCategories ?? []).map(normalizeCategory),
    [excludedCategories]
  );

  // Both the categories and each professor's category come with the result,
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

        {excluded.length > 0 && (
          <Checkbox.Root
            size="sm"
            checked={showExcluded}
            onCheckedChange={(details) => setShowExcluded(details.checked === true)}
          >
            <Checkbox.HiddenInput />
            <Checkbox.Control />
            <Checkbox.Label fontSize="xs" color="fg.muted" fontWeight="500">
              Show excluded categories
              ({excluded.map(code => categoryLabel(categories, code)).join(', ')})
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
