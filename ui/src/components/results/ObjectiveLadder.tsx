import { Box, HStack, VStack, Text, Table, Icon } from '@chakra-ui/react';
import { CircleCheck, CircleDashed, CircleDot, CirclePause, CircleSlash } from 'lucide-react';
import type { JSX } from 'react';
import type { Content, SolveProgress } from '@/types/solver';
import { parseCSV, toCSVString } from '@/utils/solverResult';
import { objectiveColor } from '@/utils/progressBar';
import { Tooltip } from '@/components/ui/tooltip';
import { statusLabel } from '@/utils/statusLabels';
import { formatDecimal } from '@/utils/numberFormat';

type Sense = 'max' | 'min';

const OBJECTIVES: { key: string; label: string; sense: Sense }[] = [
  { key: '1', label: 'Satisfação global', sense: 'max' },
  { key: '2', label: 'Equilíbrio da satisfação', sense: 'max' },
  { key: '3', label: 'Fragmentação global', sense: 'min' },
  { key: '4', label: 'Equilíbrio da fragmentação', sense: 'min' },
];

/** Linha de um objetivo, venham os números de onde vierem */
interface Stage {
  key: string;
  label: string;
  sense: Sense;
  status: string | null;
  /** Melhor limite provado para o objetivo, na unidade dele */
  bound: number | null;
  /** Distância até esse limite, na mesma unidade */
  absGap: number | null;
  /** A mesma distância como fração do limite */
  relGap: number | null;
  /** Valor alcançado na etapa deste objetivo */
  stageValue: number | null;
  /**
   * Valor final, depois das etapas seguintes; `null` enquanto roda e, na pausa, o da melhor
   * solução até então
   */
  final: number | null;
  /** Soluções encontradas; `null` se a execução não informou */
  solutions: number | null;
}

function num(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function fmt(value: number | null): string {
  if (value === null) return '—';
  return Number.isInteger(value) ? String(value) : formatDecimal(Number(value.toFixed(2)));
}

function pct(value: number | null): string {
  if (value === null) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 10 ? 0 : abs >= 1 ? 1 : 2;
  return `${formatDecimal(Number(value.toFixed(digits)))}%`;
}

function metricsOf(globalResults: Content): Record<string, string> {
  const metrics: Record<string, string> = {};
  parseCSV(toCSVString(globalResults)).forEach(row => {
    metrics[row['Métrica']] = row['Valor'];
  });
  return metrics;
}

/** Escada de uma execução terminada, lida da tabela de Resultados globais */
function stagesFromReport(
  globalResults: Content,
  statuses: Record<string, string>,
  solutions: Record<string, number>,
): Stage[] {
  const metrics = metricsOf(globalResults);

  return OBJECTIVES.map(({ key, label, sense }) => ({
    key,
    label,
    sense,
    status: statuses[key] ?? null,
    bound: num(metrics[`Limite obj ${key} (${label})`]),
    absGap: num(metrics[`Gap absoluto obj ${key} (${label})`]),
    relGap: num(metrics[`Gap relativo obj ${key} (${label}) [% do limite]`]),
    stageValue: num(metrics[`Valor da etapa obj ${key} (${label})`]),
    final: num(metrics[`Valor final obj ${key} (${label})`]),
    solutions: solutions[key] ?? null,
  }));
}

/**
 * Escada de uma execução em andamento, conforme o último envio do servidor. Com `best`, os
 * Resultados globais da melhor solução de uma execução pausada, o valor final é o dela.
 */
function stagesFromProgress(
  progress: SolveProgress,
  paused: boolean,
  best: Content | null,
): Stage[] {
  const metrics = best ? metricsOf(best) : {};
  return progress.stages.map((stage, index) => ({
    key: stage.key,
    label: stage.label,
    sense: OBJECTIVES[index]?.sense ?? 'max',
    status: paused && stage.status === 'RUNNING' ? 'PAUSED' : stage.status,
    bound: stage.bound,
    absGap: stage.abs_gap,
    relGap: stage.rel_gap,
    stageValue: stage.stage_value,
    // Rodando, as etapas seguintes ainda podem mudá-lo; só se sabe no fim.
    final: num(metrics[`Valor final obj ${stage.key} (${stage.label})`]),
    solutions: stage.solutions,
  }));
}

const ICONS: Record<string, typeof CircleCheck> = {
  OPTIMAL: CircleCheck,
  SKIPPED: CircleSlash,
  RUNNING: CircleDot,
  PAUSED: CirclePause,
  PENDING: CircleDashed,
};

function statusColor(status: string | null): string {
  if (status === 'OPTIMAL') return 'green.500';
  if (status === 'SKIPPED' || status === 'PENDING') return 'fg.subtle';
  if (status === 'PAUSED') return 'yellow.500';
  return 'blue.500';
}

function StatusCell({ stage }: { stage: Stage }): JSX.Element {
  const { status, solutions } = stage;
  const icon = (status === null ? undefined : ICONS[status]) ?? CircleDashed;
  const muted = status === 'SKIPPED' || status === 'PENDING';

  return (
    <VStack align="start" gap={0}>
      <HStack gap={1.5} align="center">
        <Icon as={icon} boxSize={4} color={statusColor(status)} />
        <Text fontSize="sm" color={muted ? 'fg.subtle' : 'fg.muted'} textTransform="lowercase">
          {statusLabel(status)}
        </Text>
      </HStack>
            {solutions !== null && solutions > 0 && (
        <Text fontSize="xs" color="fg.muted" pl="22px">
          {solutions} {solutions === 1 ? 'solução' : 'soluções'}
        </Text>
      )}
    </VStack>
  );
}

/** O gap, com tooltip para não ser confundido com uma falha */
function GapCell({ stage }: { stage: Stage }): JSX.Element {
  const { absGap, relGap, status } = stage;

  if (absGap === null) {
    return <Text fontSize="sm" color="fg.subtle">—</Text>;
  }

  const settled = status === 'OPTIMAL' || status === 'SKIPPED';
  const cell = (
    <VStack align="end" gap={0} cursor={settled ? undefined : 'help'}>
      <Text fontSize="md" fontFamily="mono">{fmt(absGap)}</Text>
      {relGap !== null && (
        <Text fontSize="xs" color="fg.muted">{pct(relGap)} do limite</Text>
      )}
    </VStack>
  );

  if (settled) return cell;

  return (
    <Tooltip
      showArrow
      openDelay={200}
      closeDelay={100}
      positioning={{ placement: 'left' }}
      contentProps={{ maxW: '280px', fontSize: 'xs', px: 3, py: 2.5 }}
      content={
        `Se existir uma solução melhor, ela é no máximo ${fmt(absGap)} melhor, e isso `
        + 'ainda não pôde ser descartado. Não significa que esta solução seja '
        + `${fmt(absGap)} pior que a melhor.`
      }
    >
      {cell}
    </Tooltip>
  );
}

function HeaderCell({
  children, width, align = 'left',
}: {
  children: string;
  width?: string;
  align?: 'left' | 'end';
}): JSX.Element {
  return (
    <Table.ColumnHeader
      w={width}
      textAlign={align}
      fontSize="xs"
      textTransform="uppercase"
      letterSpacing="wider"
      color="fg.label"
    >
      {children}
    </Table.ColumnHeader>
  );
}

interface LadderProps {
  stages: Stage[];
  /** Resumo curto ao lado do título, ex.: "3 de 4 com otimalidade provada" */
  summary: string;
  finalLabel?: string;
}

function Ladder({ stages, summary, finalLabel = 'Valor final' }: LadderProps): JSX.Element {
  return (
    <Box borderWidth="1px" borderColor="border" borderRadius="md" bg="bg.subtle" overflow="hidden">
      <HStack
        justify="space-between"
        px={4}
        py={2}
        borderBottomWidth="1px"
        borderColor="border"
      >
        <Text
          fontSize="xs"
          fontFamily="mono"
          textTransform="uppercase"
          letterSpacing="wider"
          color="fg.label" fontWeight="label"
        >
          Etapas da otimização
        </Text>
        <Text fontSize="sm" color="fg.muted">{summary}</Text>
      </HStack>

      <Box overflowX="auto">
        <Table.Root size="sm" variant="line" minW="760px">
          <Table.Header>
            <Table.Row bg="transparent">
              <HeaderCell>Etapa</HeaderCell>
              <HeaderCell width="130px">Status</HeaderCell>
              <HeaderCell width="110px" align="end">Limite</HeaderCell>
              <HeaderCell width="150px" align="end">Gap</HeaderCell>
              <HeaderCell width="130px" align="end">Valor da etapa</HeaderCell>
              <HeaderCell width="130px" align="end">{finalLabel}</HeaderCell>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {stages.map((stage, index) => (
              <Table.Row key={stage.key} bg="transparent">
                <Table.Cell>
                  <HStack gap={2.5}>
                    <Text
                      fontFamily="mono"
                      fontSize="sm"
                      color="fg"
                      w="18px"
                      textAlign="center"
                      borderLeftWidth="3px"
                      borderColor={objectiveColor(index)}
                      pl={2}
                    >
                      {stage.key}
                    </Text>
                    <VStack align="start" gap={0}>
                      <Text fontSize="sm" fontWeight="600">{stage.label}</Text>
                      <Text fontSize="xs" fontFamily="mono" color="fg.muted">
                        {stage.sense === 'max' ? 'maximizar' : 'minimizar'}
                      </Text>
                    </VStack>
                  </HStack>
                </Table.Cell>
                <Table.Cell><StatusCell stage={stage} /></Table.Cell>
                <Table.Cell textAlign="end" fontFamily="mono" fontSize="md" color="fg.muted">
                  {fmt(stage.bound)}
                </Table.Cell>
                <Table.Cell textAlign="end"><GapCell stage={stage} /></Table.Cell>
                <Table.Cell textAlign="end" fontFamily="mono" fontSize="md" color="fg.muted">
                  {fmt(stage.stageValue)}
                </Table.Cell>
                <Table.Cell textAlign="end" fontFamily="mono" fontSize="md" fontWeight="600">
                  {fmt(stage.final)}
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </Box>
    </Box>
  );
}

interface ObjectiveLadderProps {
  globalResults: Content;
  statuses: Record<string, string>;
  /**
   * Soluções encontradas em cada etapa, com as mesmas chaves das etapas. Vem do registro da
   * execução, pois nenhum relatório traz a contagem; ausente em resultado guardado antes de
   * a API enviá-la, e então a linha some.
   */
  solutions?: Record<string, number>;
}

/** Onde chegaram os quatro objetivos de uma execução terminada */
export function ObjectiveLadder({
  globalResults,
  statuses,
  solutions = {},
}: ObjectiveLadderProps): JSX.Element | null {
  const stages = stagesFromReport(globalResults, statuses, solutions);
  if (stages.every(s => s.stageValue === null && s.final === null && s.status === null)) {
    return null;
  }

  const proved = stages.filter(s => s.status === 'OPTIMAL').length;
  return <Ladder stages={stages} summary={`${proved} de ${stages.length} com otimalidade provada`} />;
}

/** A mesma escada durante a execução, para pular uma etapa cujo gap estagnou */
export function LiveObjectiveLadder({ progress, paused = false, best = null }: {
  progress: SolveProgress;
  paused?: boolean;
  /** Resultados globais da melhor solução até agora, enquanto pausada */
  best?: Content | null;
}): JSX.Element {
  const stages = stagesFromProgress(progress, paused, best);
  return (
    <Ladder
      stages={stages}
      summary={`objetivo ${progress.stage_index + 1} de ${stages.length} ${paused ? 'pausado' : 'em execução'}`}
      finalLabel={paused ? 'Valor atual' : 'Valor final'}
    />
  );
}
