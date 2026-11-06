import { useRef, type JSX } from 'react';
import {
  Card, VStack, HStack, Heading, Text, Button, Box, Icon
} from '@chakra-ui/react';
import {
  CheckCircle2, AlertTriangle, Check, FileText, Pencil, Terminal
} from 'lucide-react';
import type { EvaluationResponse } from '@/types/solver';
import { EvaluationReports } from '@/components/results/EvaluationReports';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import { StatusBadge } from '@/components/results/StatusBadge';
import { countLabel } from '@/utils/edit/format';
import { collectCharts, type ChartsExporter } from '@/utils/chartExport';
import { evaluationEntries } from '@/utils/evaluation';
import { isChartFormat, resultExportGroups, type ExportFormat } from '@/utils/exportAll';

interface EvaluationResultPanelProps {
  result: EvaluationResponse;
  showLogs: boolean;
  onToggleLogs: () => void;
  /** Abre o editor de solução; omita se a solução avaliada não pode ser editada */
  onEdit?: () => void;
  /** Turmas que o rascunho salvo mudou, para o botão oferecer continuar a edição */
  editChanges?: number;
}

export function EvaluationResultPanel({
  result,
  showLogs,
  onToggleLogs,
  onEdit,
  editChanges = 0,
}: EvaluationResultPanelProps): JSX.Element {
  const isEvaluated = result.status === 'EVALUATED';
  const statusPalette = isEvaluated ? 'blue' : 'orange';

  const charts = useRef<ChartsExporter | null>(null);
  const collect = async (format: ExportFormat) => (isChartFormat(format)
    ? collectCharts(charts, format)
    : evaluationEntries(result, format, result.status));
  const chartsUnavailable = result.reports?.professors_results === undefined
    ? 'A avaliação não trouxe os resultados por professor.'
    : undefined;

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
              <StatusBadge status={result.status} colorPalette={statusPalette} variant="solid" size="md" />
            </HStack>
            
            <HStack gap={2} flexWrap="wrap">
              {onEdit && (
                <Button size="xs" colorPalette="brand" onClick={onEdit}>
                  <Icon as={Pencil} boxSize={3.5} />
                  {editChanges > 0
                    ? `Continuar edição (${countLabel(editChanges, 'alteração', 'alterações')})`
                    : 'Editar solução'}
                </Button>
              )}
              <ExportAllMenu
                groups={resultExportGroups(chartsUnavailable)}
                archiveName={`avaliacao_${result.status}`}
                collect={collect}
              />
              <Button
                size="xs"
                variant={showLogs ? 'solid' : 'outline'}
                colorPalette={showLogs ? 'brand' : 'gray'}
                onClick={onToggleLogs}
                aria-expanded={showLogs}
                aria-controls="evaluation-log"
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
          </HStack>

          <Box
            id="evaluation-log"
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

          <EvaluationReports
            result={result}
            chartsKey="eval_charts"
            chartsRef={charts}
          />
        </VStack>
      </Card.Body>
    </Card.Root>
  );
}
