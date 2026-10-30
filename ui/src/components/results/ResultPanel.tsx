import {
  Card, VStack, HStack, Heading, Text, Badge, Button, Tabs, Box, Icon
} from '@chakra-ui/react';
import {
  CheckCircle2, AlertTriangle, Check, CircleSlash, FileText, Pencil, Terminal
} from 'lucide-react';
import { countLabel } from '@/utils/edit/format';
import type { SolverResponse } from '@/types/solver';
import { ResultView } from '@/components/results/ResultView';
import { ObjectiveLadder } from '@/components/results/ObjectiveLadder';
import { DistributionChartsPanel } from '@/components/results/DistributionChartsPanel';
import type { ChartSource } from '@/components/results/DistributionCharts';
import { METRIC_COLUMNS } from '@/utils/histograms';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import {
  SHEET_FORMATS, sheetEntry, toCSVString, toJSONString, toRows, type SheetFormat,
} from '@/utils/solverResult';
import { statusLabel } from '@/utils/statusLabels';
import { memo, useCallback, useMemo, type JSX } from 'react';

const RESULT_TABS = [
  { key: 'solution', label: 'Solução' },
  { key: 'execution_time_results', label: 'Tempo de execução' },
  { key: 'global_results', label: 'Resultados globais' },
  { key: 'professors_results', label: 'Resultados por professor' },
  { key: 'distribution_results', label: 'Distribuição detalhada' },
] as const;

interface ResultPanelProps {
  result: SolverResponse;
  showLogs: boolean;
  onToggleLogs: () => void;
  /** Opens the solution editor. Omit where the run cannot be edited. */
  onEdit?: () => void;
  /** Classes the saved edit draft has moved, so the button can offer to continue it */
  editChanges?: number;
}

export const ResultPanel = memo(function ResultPanel({
  result, showLogs, onToggleLogs, onEdit, editChanges = 0,
}: ResultPanelProps): JSX.Element {
  const isOptimal = result.status === 'OPTIMAL';
  const isFeasible = result.status === 'FEASIBLE';
  // An aborted run stopped early but carries a real solution, so it gets the
  // reports and the charts like any other; only the objective order is partial.
  const isAborted = result.status === 'ABORTED';
  const isSuccess = isOptimal || isFeasible || isAborted;

  const statusPalette = isOptimal ? 'green' : isFeasible ? 'blue' : isAborted ? 'orange' : 'red';

  const chartSources: ChartSource[] = useMemo(
    () => [{
      name: 'Solução',
      rows: toRows(result.reports.professors_results),
      columnFor: (metricId: string) => METRIC_COLUMNS[metricId].single,
    }],
    [result.reports.professors_results]
  );

  const collectSheets = useCallback(async (format: SheetFormat) => RESULT_TABS.map(t => {
    const content = t.key === 'solution' ? result.solution.content : result.reports[t.key];
    const text = format === 'csv' ? toCSVString(content) : toJSONString(content);
    return sheetEntry(text, `${t.key}_${result.status}`, format);
  }), [result]);

  // Held across renders so toggling the log or recounting the edit draft does
  // not re-render every report table, which takes most of a second on a slow machine.
  const reports = useMemo(() => (
    <>
      {isSuccess && (
        <ObjectiveLadder
          globalResults={result.reports.global_results}
          statuses={result.objective_statuses ?? {}}
          solutions={result.stage_solutions}
        />
      )}

      {isSuccess && <DistributionChartsPanel sources={chartSources}
        excludedCategories={result.excluded_categories ?? null}
        storageKey="solve_charts" />}

      {isSuccess ? (
        <Tabs.Root defaultValue="solution" variant="enclosed" size="sm">
          <HStack justify="space-between" align="center" gap={3} flexWrap="wrap">
            <Tabs.List bg="bg.subtle" p={1} borderRadius="md" border="1px solid" borderColor="border">
              {RESULT_TABS.map(t => (
                <Tabs.Trigger 
                  key={t.key} 
                  value={t.key}
                  px={3}
                  py={1.5}
                  fontWeight="600"
                  _selected={{ bg: "bg.panel", boxShadow: "sm", color: "blue.600" }}
                >
                  {t.label}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <ExportAllMenu
              formats={SHEET_FORMATS}
              archiveName={`resultados_${result.status}`}
              collect={collectSheets}
            />
          </HStack>
          {RESULT_TABS.map(t => (
            <Tabs.Content key={t.key} value={t.key} pt={4}>
              <ResultView
                content={t.key === 'solution' ? result.solution.content : result.reports[t.key]}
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
            Nenhuma tabela de resultados disponível. Consulte o registro de execução.
          </Text>
        </Box>
      )}
    </>
  ), [result, isSuccess, chartSources, collectSheets]);

  return (
    <Card.Root 
      variant="outline" 
      shadow="md"
      borderTop="4px solid"
      borderTopColor={`${statusPalette}.500`}
      bg="bg.panel"
      borderRadius="lg"
      overflow="hidden"
    >
      <Card.Body p={5}>
        <VStack align="stretch" gap={5}>
          
          <HStack justify="space-between" align="center" flexWrap="wrap" gap={3}>
            <HStack gap={2.5}>
              <Icon 
                as={isAborted ? CircleSlash : isSuccess ? CheckCircle2 : AlertTriangle}
                boxSize={5} 
                color={`${statusPalette}.500`} 
              />
              <Heading size="md">
                Resultado da otimização
              </Heading>
              <Badge size="md" colorPalette={statusPalette} variant="solid" fontFamily="mono" textTransform="uppercase">
                {statusLabel(result.status)}
              </Badge>
            </HStack>

            <HStack gap={2} flexWrap="wrap">
              {isSuccess && onEdit && (
                <Button size="xs" colorPalette="blue" onClick={onEdit}>
                  <Icon as={Pencil} boxSize={3.5} />
                  {editChanges > 0
                    ? `Continuar edição (${countLabel(editChanges, 'alteração', 'alterações')})`
                    : 'Editar solução'}
                </Button>
              )}
              <Button
                size="xs"
                variant={showLogs ? 'solid' : 'outline'}
                colorPalette={showLogs ? 'blue' : 'gray'}
                onClick={onToggleLogs}
                _active={{ transform: 'scale(0.97)' }}
                transition="all 0.2s ease"
              >
                <Icon 
                  as={showLogs ? Check : FileText} 
                  boxSize={3.5}
                  style={{ 
                    transition: 'transform 0.25s ease' 
                  }}
                />
                {showLogs ? 'Ocultar registro de execução' : 'Ver registro de execução'}
              </Button>
            </HStack>
          </HStack>

          <Box
            maxH={showLogs ? "450px" : "0px"}
            opacity={showLogs ? 1 : 0}
            transform={showLogs ? "translateY(0px)" : "translateY(-8px)"}
            overflow="hidden"
            pointerEvents={showLogs ? "auto" : "none"}
            transition="max-height 0.35s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease, transform 0.35s cubic-bezier(0.16, 1, 0.3, 1)"
            style={{ willChange: 'max-height, opacity, transform' }}
          >
            <VStack align="stretch" gap={1.5} pb={1}>
              <HStack gap={1.5} px={1} color="fg.muted" align="center">
                <Icon as={Terminal} boxSize={3.5} />
                <Text fontSize="10px" fontFamily="mono" textTransform="uppercase" letterSpacing="wider" flex={1}>
                  Saída bruta do otimizador
                </Text>
              </HStack>
              <Box
                as="pre"
                p={3.5}
                borderRadius="md"
                bg="neutral.950"
                color="neutral.50"
                overflow="auto"
                maxH="380px"
                fontSize="xs"
                fontFamily="mono"
                whiteSpace="pre-wrap"
                border="1px solid"
                borderColor="neutral.800"
                boxShadow="inner"
              >
                {result.log.join('\n')}
              </Box>
            </VStack>
          </Box>

          {reports}
        </VStack>
      </Card.Body>
    </Card.Root>
  );
});
