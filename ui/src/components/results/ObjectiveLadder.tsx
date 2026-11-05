import { Box, HStack, VStack, Text, Table, Icon } from '@chakra-ui/react';
import { CircleCheck, CircleDashed, CircleDot, CircleSlash } from 'lucide-react';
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

/** One objective's row, however the numbers were sourced */
interface Stage {
  key: string;
  label: string;
  sense: Sense;
  status: string | null;
  /** Best bound proved for this objective, in its own units */
  bound: number | null;
  /** Distance from that bound, in the same units */
  absGap: number | null;
  /** The same distance as a share of the bound */
  relGap: number | null;
  /** The value reached while this objective was the one being optimized */
  stageValue: number | null;
  /** Where it settled once every later objective had run. Null mid-run. */
  final: number | null;
  /** Solutions found. Null when the run that produced these never reported it. */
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

/** The ladder of a finished run, read back from its Global Results table */
function stagesFromReport(
  globalResults: Content,
  statuses: Record<string, string>,
  solutions: Record<string, number>,
): Stage[] {
  const metrics: Record<string, string> = {};
  parseCSV(toCSVString(globalResults)).forEach(row => {
    metrics[row['Métrica']] = row['Valor'];
  });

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

/** The ladder of a running solve, as the server last published it */
function stagesFromProgress(progress: SolveProgress): Stage[] {
  return progress.stages.map((stage, index) => ({
    key: stage.key,
    label: stage.label,
    sense: OBJECTIVES[index]?.sense ?? 'max',
    status: stage.status,
    bound: stage.bound,
    absGap: stage.abs_gap,
    relGap: stage.rel_gap,
    stageValue: stage.stage_value,
    // A later objective may still move it, so it is only known at the end.
    final: null,
    solutions: stage.solutions,
  }));
}

const ICONS: Record<string, typeof CircleCheck> = {
  OPTIMAL: CircleCheck,
  SKIPPED: CircleSlash,
  RUNNING: CircleDot,
  PENDING: CircleDashed,
};

function statusColor(status: string | null): string {
  if (status === 'OPTIMAL') return 'green.500';
  if (status === 'SKIPPED' || status === 'PENDING') return 'fg.subtle';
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
      {/* pl clears the icon and its gap, so the count sits under the status word. */}
      {solutions !== null && solutions > 0 && (
        <Text fontSize="xs" color="fg.muted" pl="22px">
          {solutions} {solutions === 1 ? 'solução' : 'soluções'}
        </Text>
      )}
    </VStack>
  );
}

/** The gap, tooltipped so it is not read as a shortfall */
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
  /** Short summary shown opposite the title, e.g. "3 de 4 com otimalidade provada" */
  summary: string;
}

function Ladder({ stages, summary }: LadderProps): JSX.Element {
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
              <HeaderCell width="130px" align="end">Valor final</HeaderCell>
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
   * Solutions each objective visited, keyed as the stages are. No report
   * carries the count, so it comes from the run record itself; omitted for a
   * result stored before the API sent it, which leaves the line off.
   */
  solutions?: Record<string, number>;
}

/** Where a finished run's four objectives landed */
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

/** The same ladder mid-run, so a stage can be skipped once its gap stalls */
export function LiveObjectiveLadder({ progress }: { progress: SolveProgress }): JSX.Element {
  const stages = stagesFromProgress(progress);
  return (
    <Ladder
      stages={stages}
      summary={`objetivo ${progress.stage_index + 1} de ${stages.length} em execução`}
    />
  );
}
