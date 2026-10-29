import {
  Card, VStack, HStack, Heading, Text, Badge, Button, Tabs, Box, Icon
} from '@chakra-ui/react';
import {
  CheckCircle2, AlertTriangle, Check, FileText, Terminal
} from 'lucide-react';
import type { EvaluationResponse } from '@/types/solver';
import { ResultView } from '@/components/results/ResultView';
import { DistributionChartsPanel } from '@/components/results/DistributionChartsPanel';
import type { ChartSource } from '@/components/results/DistributionCharts';
import { METRIC_COLUMNS } from '@/utils/histograms';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import {
  SHEET_FORMATS, sheetEntry, toCSVString, toJSONString, toRows, type SheetFormat,
} from '@/utils/solverResult';
import { statusLabel } from '@/utils/statusLabels';
import { useMemo, type JSX } from 'react';

const EVAL_TABS = [
  { key: 'global_results', label: 'Resultados globais' },
  { key: 'professors_results', label: 'Resultados por professor' },
  { key: 'distribution_results', label: 'Distribuição detalhada' },
] as const;

interface EvaluationResultPanelProps {
  result: EvaluationResponse;
  showLogs: boolean;
  onToggleLogs: () => void;
}

export function EvaluationResultPanel({
  result,
  showLogs,
  onToggleLogs,
}: EvaluationResultPanelProps): JSX.Element {
  const isEvaluated = result.status === 'EVALUATED';
  const statusPalette = isEvaluated ? 'blue' : 'orange';

  const availableReports = EVAL_TABS.filter((t) => result.reports?.[t.key] !== undefined);

  const professorsReport = result.reports?.professors_results;
  const chartSources: ChartSource[] = useMemo(
    () => (professorsReport === undefined ? [] : [{
      name: 'Solução',
      rows: toRows(professorsReport),
      columnFor: (metricId: string) => METRIC_COLUMNS[metricId].single,
    }]),
    [professorsReport]
  );

  const collectSheets = async (format: SheetFormat) => availableReports.map(t => {
    const content = result.reports[t.key];
    const text = format === 'csv' ? toCSVString(content) : toJSONString(content);
    return sheetEntry(text, `${t.key}_${result.status}`, format);
  });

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
                as={isEvaluated ? CheckCircle2 : AlertTriangle} 
                boxSize={5} 
                color={`${statusPalette}.500`} 
              />
              <Heading size="md">
                Resultado da avaliação
              </Heading>
              <Badge size="md" colorPalette={statusPalette} variant="solid" fontFamily="mono" textTransform="uppercase">
                {statusLabel(result.status)}
              </Badge>
            </HStack>
            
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
                style={{ transition: 'transform 0.25s ease' }}
              />
              {showLogs ? 'Ocultar registros' : 'Ver registros'}
            </Button>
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
                  Saída bruta da avaliação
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
                {result.log ? result.log.join('\n') : 'Nenhum registro gerado.'}
              </Box>
            </VStack>
          </Box>

          <DistributionChartsPanel sources={chartSources}
            excludedCategories={result.excluded_categories ?? null}
            storageKey="eval_charts" />

          {availableReports.length > 0 ? (
            <Tabs.Root defaultValue="global_results" variant="enclosed" size="sm">
              <HStack justify="space-between" align="center" gap={3} flexWrap="wrap">
                <Tabs.List bg="bg.subtle" p={1} borderRadius="md" border="1px solid" borderColor="border">
                  {availableReports.map((t) => (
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
                  archiveName={`avaliacao_${result.status}`}
                  collect={collectSheets}
                />
              </HStack>
              {availableReports.map((t) => (
                <Tabs.Content key={t.key} value={t.key} pt={4}>
                  <ResultView
                    content={result.reports[t.key]}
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
        </VStack>
      </Card.Body>
    </Card.Root>
  );
}
