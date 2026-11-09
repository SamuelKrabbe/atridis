import {
  Card, VStack, HStack, Heading, Text, Button, Tabs, Box, Icon
} from '@chakra-ui/react';
import {
  CheckCircle2, AlertTriangle, Check, CircleSlash, FileText, Pause, Pencil, Terminal
} from 'lucide-react';
import { countLabel } from '@/utils/edit/format';
import type { SolverResponse } from '@/types/solver';
import { ResultView } from '@/components/results/ResultView';
import { ObjectiveLadder } from '@/components/results/ObjectiveLadder';
import { DistributionChartsPanel } from '@/components/results/DistributionChartsPanel';
import type { ChartSource } from '@/components/results/DistributionCharts';
import { METRIC_COLUMNS } from '@/utils/histograms';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import { StatusBadge } from '@/components/results/StatusBadge';
import { collectCharts, type ChartsExporter } from '@/utils/chartExport';
import { isChartFormat, resultExportGroups, type ExportFormat } from '@/utils/exportAll';
import { sheetEntry, toCSVString, toJSONString, toRows } from '@/utils/solverResult';
import { memo, useCallback, useMemo, useRef, type JSX } from 'react';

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
  /** Abre o editor de solução; omita se a execução não pode ser editada */
  onEdit?: () => void;
  /** Turmas que o rascunho salvo mudou, para o botão oferecer continuar a edição */
  editChanges?: number;
}

export const ResultPanel = memo(function ResultPanel({
  result, showLogs, onToggleLogs, onEdit, editChanges = 0,
}: ResultPanelProps): JSX.Element {
  const isOptimal = result.status === 'OPTIMAL';
  const isFeasible = result.status === 'FEASIBLE';
  // Execução interrompida parou cedo mas traz uma solução real: tem relatórios e gráficos
  // como as outras, só a escada dos objetivos fica incompleta.
  const isAborted = result.status === 'ABORTED';
  // A melhor solução de uma execução pausada, que ainda pode melhorar.
  const isPaused = result.status === 'PAUSED';
  const isSuccess = isOptimal || isFeasible || isAborted || isPaused;

  const statusPalette = isOptimal ? 'green' : isFeasible ? 'blue' : isAborted ? 'orange'
    : isPaused ? 'yellow' : 'red';

  const chartSources: ChartSource[] = useMemo(
    () => [{
      name: 'Solução',
      rows: toRows(result.reports.professors_results),
      columnFor: (metricId: string) => METRIC_COLUMNS[metricId].single,
    }],
    [result.reports.professors_results]
  );

  const charts = useRef<ChartsExporter | null>(null);

  const collect = useCallback(async (format: ExportFormat) => {
    if (isChartFormat(format)) return collectCharts(charts, format);
    return RESULT_TABS.map(t => {
      const content = t.key === 'solution' ? result.solution.content : result.reports[t.key];
      const text = format === 'csv' ? toCSVString(content) : toJSONString(content);
      return sheetEntry(text, `${t.key}_${result.status}`, format);
    });
  }, [result]);

  // “Tomou em seguida o pão e depois de ter dado graças, partiu-o e deu-lho,
  // dizendo: Isto é o meu corpo, que é dado por vós; fazei isto em memória de
  // mim. Do mesmo modo tomou também o cálice, depois de cear, dizendo: Este
  // cálice é a Nova Aliança em meu sangue, que é derramado por vós.”
  // Lc 22,19-20

  // Memoizado para que alternar o log ou recontar o rascunho não re-renderize as tabelas,
  // o que leva quase um segundo em máquina lenta.
  const reports = useMemo(() => (
    <>
      {isSuccess && !isPaused && (
        <ObjectiveLadder
          globalResults={result.reports.global_results}
          statuses={result.objective_statuses ?? {}}
          solutions={result.stage_solutions}
        />
      )}

      {isSuccess && <DistributionChartsPanel sources={chartSources}
        excludedCategories={result.excluded_categories ?? null}
        storageKey="solve_charts" exportRef={charts} />}

      {isSuccess ? (
        <Tabs.Root defaultValue="solution" variant="enclosed" size="sm" lazyMount>
          <Tabs.List bg="bg.subtle" p={1} borderRadius="md" border="1px solid" borderColor="border">
            {RESULT_TABS.map(t => (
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
  ), [result, isSuccess, isPaused, chartSources]);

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
                as={isAborted ? CircleSlash : isPaused ? Pause : isSuccess ? CheckCircle2 : AlertTriangle}
                boxSize={5} 
                color={`${statusPalette}.500`} 
              />
              <Heading size="md">
                {isPaused ? 'Melhor solução até agora' : 'Resultado da otimização'}
              </Heading>
              <StatusBadge status={result.status} colorPalette={statusPalette} variant="solid" size="md" />
            </HStack>

            <HStack gap={2} flexWrap="wrap">
              {isSuccess && onEdit && (
                <Button size="xs" colorPalette="brand" onClick={onEdit}>
                  <Icon as={Pencil} boxSize={3.5} />
                  {editChanges > 0
                    ? `Continuar edição (${countLabel(editChanges, 'alteração', 'alterações')})`
                    : 'Editar solução'}
                </Button>
              )}
              {isSuccess && (
                <ExportAllMenu
                  groups={resultExportGroups()}
                  archiveName={`resultados_${result.status}`}
                  collect={collect}
                />
              )}
              <Button
                size="xs"
                variant={showLogs ? 'solid' : 'outline'}
                colorPalette={showLogs ? 'brand' : 'gray'}
                onClick={onToggleLogs}
                aria-expanded={showLogs}
                aria-controls="run-log"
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
            id="run-log"
            inert={!showLogs}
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
