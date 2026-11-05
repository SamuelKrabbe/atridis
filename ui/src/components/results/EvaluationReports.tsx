import { useMemo, type JSX, type ReactNode } from 'react';
import { Box, HStack, Tabs, Text } from '@chakra-ui/react';
import type { EvaluationResponse } from '@/types/solver';
import type { ChartSource } from '@/components/results/DistributionCharts';
import { DistributionChartsPanel } from '@/components/results/DistributionChartsPanel';
import { ResultView } from '@/components/results/ResultView';
import { availableSheets, evaluationSheet } from '@/utils/evaluation';
import { METRIC_COLUMNS } from '@/utils/histograms';
import { toRows } from '@/utils/solverResult';

interface EvaluationReportsProps {
  result: EvaluationResponse;
  /** Prefixo do sessionStorage em que os gráficos guardam suas escolhas */
  chartsKey: string;
  /** Ao lado das abas, como o menu de exportação */
  actions?: ReactNode;
}

/** Gráficos de distribuição e tabelas de uma solução avaliada */
export function EvaluationReports({ result, chartsKey, actions }: EvaluationReportsProps): JSX.Element {
  const sheets = availableSheets(result);

  const professorsReport = result.reports?.professors_results;
  const chartSources: ChartSource[] = useMemo(
    () => (professorsReport === undefined ? [] : [{
      name: 'Solução',
      rows: toRows(professorsReport),
      columnFor: (metricId: string) => METRIC_COLUMNS[metricId].single,
    }]),
    [professorsReport]
  );

  return (
    <>
      <DistributionChartsPanel
        sources={chartSources}
        excludedCategories={result.excluded_categories ?? null}
        storageKey={chartsKey}
      />

      {sheets.length > 0 ? (
        <Tabs.Root defaultValue={sheets[0].key} variant="enclosed" size="sm">
          <HStack justify="space-between" align="center" gap={3} flexWrap="wrap">
            <Tabs.List bg="bg.subtle" p={1} borderRadius="md" border="1px solid" borderColor="border">
              {sheets.map((t) => (
                <Tabs.Trigger
                  key={t.key}
                  value={t.key}
                  px={3}
                  py={1.5}
                  fontWeight="600"
                  _selected={{ bg: "bg.panel", boxShadow: "sm", color: "brand.600" }}
                >
                  {t.label}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            {actions}
          </HStack>
          {sheets.map((t) => (
            <Tabs.Content key={t.key} value={t.key} pt={4}>
              <ResultView
                content={evaluationSheet(result, t.key)!}
                label={t.label}
                filenameBase={t.key}
                status={result.status}
              />
            </Tabs.Content>
          ))}
        </Tabs.Root>
      ) : (
        <Box py={6} textAlign="center" bg="bg.subtle" borderRadius="md" border="1px dashed" borderColor="border">
          <Text fontSize="sm" color="fg.muted">
            Nenhuma tabela de resultados disponível. Consulte os registros.
          </Text>
        </Box>
      )}
    </>
  );
}
