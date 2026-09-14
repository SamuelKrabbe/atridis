import { lazy, Suspense, type JSX } from 'react';
import { Box, Spinner } from '@chakra-ui/react';
import type { ChartSource } from '@/components/results/DistributionCharts';

// Recharts is the heaviest import here and nothing charts until a run
// finishes, so the panel stays out of the initial bundle.
const DistributionCharts = lazy(() =>
  import('@/components/results/DistributionCharts')
    .then(module => ({ default: module.DistributionCharts }))
);

interface DistributionChartsPanelProps {
  sources: ChartSource[];
  /** The run's excluded categories; null for a result stored before they were sent */
  excludedCategories: string[] | null;
  storageKey: string;
}

export function DistributionChartsPanel({
  sources,
  excludedCategories,
  storageKey,
}: DistributionChartsPanelProps): JSX.Element | null {
  if (!sources.length) return null;

  return (
    <Suspense
      fallback={
        <Box py={10} textAlign="center" bg="bg.subtle" borderRadius="lg" border="1px solid" borderColor="border">
          <Spinner size="sm" color="fg.muted" />
        </Box>
      }
    >
      <DistributionCharts
        sources={sources}
        excludedCategories={excludedCategories}
        storageKey={storageKey}
      />
    </Suspense>
  );
}
