import { lazy, Suspense, type JSX } from 'react';
import { Box, Spinner } from '@chakra-ui/react';
import type { ChartSource } from '@/components/results/DistributionCharts';

// Recharts is the heaviest thing the interface pulls in, and nothing charts
// until a run has finished, so the whole panel stays out of the initial bundle
const DistributionCharts = lazy(() =>
  import('@/components/results/DistributionCharts')
    .then(module => ({ default: module.DistributionCharts }))
);

interface DistributionChartsPanelProps {
  sources: ChartSource[];
  storageKey: string;
}

export function DistributionChartsPanel({
  sources,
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
      <DistributionCharts sources={sources} storageKey={storageKey} />
    </Suspense>
  );
}
