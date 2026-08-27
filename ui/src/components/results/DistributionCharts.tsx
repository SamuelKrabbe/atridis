import { useMemo, type JSX } from 'react';
import { Box, HStack, VStack, Text, Icon, Checkbox, SimpleGrid } from '@chakra-ui/react';
import { BarChart3 } from 'lucide-react';
import { usePersistentState } from '@/hooks/usePersistentState';
import { HistogramChart } from '@/components/results/HistogramChart';
import {
  METRICS, buildBins, collectValues, toChartRows,
  type ProfessorRow, type Series,
} from '@/utils/histograms';

/** Column of the professor rows holding the alias the exclusion filter reads. */
const ALIAS_COLUMN = 'Professor';

export interface ChartSource {
  /** Legend entry. A single source is unlabelled, so any name will do. */
  name: string;
  rows: ProfessorRow[];
  /** Column this source keeps a metric under, by `MetricSpec.id`. */
  columnFor: (metricId: string) => string;
}

interface DistributionChartsProps {
  sources: ChartSource[];
  /** Distinguishes the checkbox state and the exported filenames per page. */
  storageKey: string;
}

/**
 * The four professor distributions, side by side.
 *
 * Sits above the report tables because it answers the question the tables only
 * support: whether a solution spreads satisfaction and load evenly, or buys a
 * good total by treating a few professors badly.
 */
export function DistributionCharts({
  sources,
  storageKey,
}: DistributionChartsProps): JSX.Element | null {
  const [excludeTemporary, setExcludeTemporary] = usePersistentState<boolean>(
    `${storageKey}_exclude_temp`,
    true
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
            excludeTemporary
          ),
        }));
        return {
          metric,
          rows: toChartRows(buildBins(series, metric.cap), series.map(s => s.name)),
        };
      }),
    [sources, excludeTemporary]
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
          <VStack align="start" gap={0}>
            <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
              Distribution across professors
            </Text>
          </VStack>
        </HStack>

        <Checkbox.Root
          size="sm"
          checked={excludeTemporary}
          onCheckedChange={(details) => setExcludeTemporary(details.checked === true)}
        >
          <Checkbox.HiddenInput />
          <Checkbox.Control />
          <Checkbox.Label fontSize="xs" color="fg.muted" fontWeight="500">
            Exclude substitute, voluntary and external professors
          </Checkbox.Label>
        </Checkbox.Root>
      </HStack>

      <SimpleGrid columns={{ base: 1, xl: 2 }} gap={4} p={4}>
        {charts.map(({ metric, rows }) => (
          <HistogramChart
            key={metric.id}
            title={metric.title}
            caption={metric.caption}
            axisLabel={metric.axisLabel}
            rows={rows}
            seriesNames={seriesNames}
            filenameBase={`${storageKey}_${metric.id}`}
          />
        ))}
      </SimpleGrid>
    </Box>
  );
}
