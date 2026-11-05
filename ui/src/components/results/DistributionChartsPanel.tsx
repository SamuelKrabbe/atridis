import { lazy, Suspense, type JSX, type Ref } from 'react';
import { Box, Spinner } from '@chakra-ui/react';
import type { ChartSource } from '@/components/results/DistributionCharts';
import type { ChartsExporter } from '@/utils/chartExport';

// Carregado sob demanda: o Recharts é a dependência mais pesada e só é usado depois de uma
// execução.
const DistributionCharts = lazy(() =>
  import('@/components/results/DistributionCharts')
    .then(module => ({ default: module.DistributionCharts }))
);

interface DistributionChartsPanelProps {
  sources: ChartSource[];
  /** Categorias excluídas na execução; `null` em resultado guardado antes de a API enviá-las */
  excludedCategories: string[] | null;
  storageKey: string;
  exportRef?: Ref<ChartsExporter>;
}

export function DistributionChartsPanel({
  sources,
  excludedCategories,
  storageKey,
  exportRef,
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
        exportRef={exportRef}
      />
    </Suspense>
  );
}
