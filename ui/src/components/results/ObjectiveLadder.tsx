import { Box, HStack, VStack, Text, Table, Icon } from '@chakra-ui/react';
import { CircleCheck, CircleDashed, CircleSlash } from 'lucide-react';
import type { JSX } from 'react';
import type { Content } from '@/types/solver';
import { parseCSV, toCSVString } from '@/utils/solverResult';
import { objectiveColor } from '@/utils/progressBar';

type Sense = 'max' | 'min';

// `budget` names the metric carrying the relaxation factor: 'percent' is a share of the
// stage value, 'absolute' is raw objective units. Objective 4 is never relaxed — nothing follows
const OBJECTIVES: {
  key: string;
  label: string;
  sense: Sense;
  budget: { metric: string; unit: 'percent' | 'absolute' } | null;
}[] = [
  {
    key: '1', label: 'Global satisfaction', sense: 'max',
    budget: { metric: 'Relaxation Factor obj 1 [%]', unit: 'percent' },
  },
  {
    key: '2', label: 'Satisfaction balance', sense: 'max',
    budget: { metric: 'Relaxation Factor obj 2 [%]', unit: 'percent' },
  },
  {
    key: '3', label: 'Global fragmentation', sense: 'min',
    budget: { metric: 'Relaxation Factor obj 3', unit: 'absolute' },
  },
  { key: '4', label: 'Fragmentation balance', sense: 'min', budget: null },
];

interface Stage {
  key: string;
  label: string;
  sense: Sense;
  status: string | null;
  stageValue: number | null;
  final: number | null;
  stageValueText: string;
  finalText: string;
  /**
   * Signed distance from the stage value, in "worse" terms. Negative is possible: a stage
   * that timed out before proving optimality can be beaten by a later one.
   */
  deviation: number | null;
  /** Drift as a share of the stage value, in percent. */
  deviationPercent: number | null;
  /** How far the relaxation factor let this stage deviate, in the objective's own units. */
  allowance: number | null;
  /** The same allowance as a share of the stage value, in percent. */
  allowancePercent: number | null;
  budgetIsPercent: boolean;
  /** Best bound CP-SAT proved for this objective, in the objective's own units. */
  bound: number | null;
  /** Distance from that bound the stage never closed, in the objective's own units. */
  absGap: number | null;
  /**
   * The same distance as a share of the stage value, which is the MIP relative gap.
   * Every percentage here shares that denominator, so the gap and the deviation add up.
   */
  relGap: number | null;
}

function num(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

function fmt(value: number | null): string {
  if (value === null) return '—';
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function buildStages(
  metrics: Record<string, string>,
  statuses: Record<string, string>,
): Stage[] {
  return OBJECTIVES.map(({ key, label, sense, budget }) => {
    const stageValue = num(metrics[`Stage value obj ${key} (${label})`]);
    const final = num(metrics[`Final value obj ${key} (${label})`]);
    const scale = stageValue === null || stageValue === 0 ? null : Math.abs(stageValue);

    const deviation =
      stageValue === null || final === null
        ? null
        : sense === 'max' ? stageValue - final : final - stageValue;

    const factor = budget === null ? null : num(metrics[budget.metric]);
    const allowance =
      factor === null || scale === null
        ? null
        : budget?.unit === 'percent' ? scale * (factor / 100) : factor;

    const bound = num(metrics[`Bound obj ${key} (${label})`]);
    const absGap = num(metrics[`Absolute gap obj ${key} (${label})`]);
    const relGap = num(metrics[`Relative gap obj ${key} (${label}) [% of stage value]`]);

    return {
      key,
      label,
      sense,
      status: statuses[key] ?? null,
      stageValue,
      final,
      stageValueText: fmt(stageValue),
      finalText: fmt(final),
      deviation,
      deviationPercent: deviation === null || scale === null ? null : (deviation / scale) * 100,
      allowance,
      allowancePercent: allowance === null || scale === null ? null : (allowance / scale) * 100,
      budgetIsPercent: budget?.unit === 'percent',
      bound,
      absGap,
      relGap,
    };
  });
}

/** Names every unit between the bound and the final value, in the objective's own units. */
function boundTitle(stage: Stage): string {
  const { status, bound, absGap, deviation } = stage;
  const head = status ? status.toLowerCase() : 'not reported';
  if (bound === null || absGap === null) return head;

  const parts = [`bound ${fmt(bound)}`];
  if (absGap > 0) parts.push(`${fmt(absGap)} never proved`);
  if (deviation !== null && deviation > 0) {
    parts.push(`${fmt(deviation)} relaxed`);
  } else if (deviation !== null && deviation < 0) {
    parts.push(`${fmt(-deviation)} regained after this objective ended`);
  }
  return `${head} — ${parts.join(', ')}`;
}

function StatusMark({ stage }: { stage: Stage }): JSX.Element {
  const { status, relGap } = stage;
  const optimal = status === 'OPTIMAL';
  // A skipped objective was never optimized: not the same as settling for feasible
  const skipped = status === 'SKIPPED';
  const icon = optimal ? CircleCheck : skipped ? CircleSlash : CircleDashed;
  // Only an unproven stage has a gap to name: OPTIMAL closed it, SKIPPED never opened one
  const margin = optimal || skipped ? null : relGap;

  return (
    <HStack gap={1.5} align="start" title={boundTitle(stage)}>
      <Icon
        as={icon}
        boxSize={4}
        mt={0.5}
        color={optimal ? 'green.500' : skipped ? 'fg.subtle' : 'blue.500'}
      />
      <VStack align="start" gap={0}>
        <Text
          fontSize="sm"
          color={skipped ? 'fg.subtle' : 'fg.muted'}
          textTransform="lowercase"
        >
          {status ? status.toLowerCase() : 'unknown'}
        </Text>
        {margin !== null && (
          <Text fontSize="xs" color="fg.subtle">{pct(margin)} gap</Text>
        )}
      </VStack>
    </HStack>
  );
}

function pct(value: number | null): string {
  if (value === null) return '—';
  const abs = Math.abs(value);
  const digits = abs >= 10 ? 0 : abs >= 1 ? 1 : 2;
  return `${Number(value.toFixed(digits))}%`;
}

function DeviationCell({ stage }: { stage: Stage }): JSX.Element {
  const { deviation, deviationPercent, allowance, allowancePercent, budgetIsPercent } = stage;

  if (deviation === null) {
    return <Text fontSize="sm" color="fg.subtle">—</Text>;
  }

  if (deviation === 0) {
    return <Text fontSize="sm" color="fg.muted">unchanged</Text>;
  }

  if (deviation < 0) {
    return (
      <VStack align="start" gap={0.5}>
        <Text fontSize="md" fontFamily="mono" fontWeight="600" color="green.600">
          {fmt(-deviation)} better
        </Text>
        <Text fontSize="xs" color="fg.muted">found after this objective ended</Text>
      </VStack>
    );
  }

  // Headline uses the unit the relaxation factor was set in, matching the knob on Solver Setup
  const headline = budgetIsPercent && deviationPercent !== null
    ? `${pct(deviationPercent)} worse`
    : `${fmt(deviation)} worse`;

  const share = allowance !== null && allowance > 0 ? Math.min(1, deviation / allowance) : null;

  const detail = allowance === null
    ? 'given up to later objectives'
    : budgetIsPercent
      ? `${fmt(deviation)} (${pct(deviationPercent)}) of ${fmt(allowance)} (${pct(allowancePercent)}) allowed`
      : `${fmt(deviation)} of ${fmt(allowance)} allowed`;

  return (
    <VStack align="start" gap={0.5}>
      <Text fontSize="md" fontFamily="mono" fontWeight="600" color="orange.600">
        {headline}
      </Text>
      <Text fontSize="xs" color="fg.muted">{detail}</Text>
      {share !== null && (
        <Box w="150px" h="4px" borderRadius="full" bg="bg.emphasized" overflow="hidden" mt={0.5}>
          <Box w={`${Math.max(4, share * 100)}%`} h="100%" bg="orange.500" borderRadius="full" />
        </Box>
      )}
    </VStack>
  );
}

interface ObjectiveLadderProps {
  globalResults: Content;
  statuses: Record<string, string>;
}

export function ObjectiveLadder({ globalResults, statuses }: ObjectiveLadderProps): JSX.Element | null {
  const rows = parseCSV(toCSVString(globalResults));
  const metrics: Record<string, string> = {};
  rows.forEach(row => { metrics[row['Metric']] = row['Value']; });

  const stages = buildStages(metrics, statuses);
  if (stages.every(s => s.stageValue === null && s.final === null && s.status === null)) return null;

  const proved = stages.filter(s => s.status === 'OPTIMAL').length;

  return (
    <Box borderWidth="1px" borderColor="border" borderRadius="md" bg="bg.subtle" overflow="hidden">
      <HStack justify="space-between" px={4} py={2.5} borderBottomWidth="1px" borderColor="border">
        <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
          Objective Stages
        </Text>
        <Text fontSize="sm" color="fg.muted">
          {proved} of {stages.length} proved optimal
        </Text>
      </HStack>

      <Box overflowX="auto">
        <Table.Root size="md" variant="line" minW="800px">
          <Table.Header>
            <Table.Row bg="transparent">
              <Table.ColumnHeader fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
                Objective
              </Table.ColumnHeader>
              <Table.ColumnHeader w="150px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
                Status
              </Table.ColumnHeader>
              <Table.ColumnHeader w="150px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted" textAlign="end">
                Stage value
              </Table.ColumnHeader>
              <Table.ColumnHeader w="120px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted" textAlign="end">
                Final value
              </Table.ColumnHeader>
              <Table.ColumnHeader w="270px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
                Deviation
              </Table.ColumnHeader>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {stages.map((stage, index) => (
              <Table.Row key={stage.key} bg="transparent">
                <Table.Cell>
                  <HStack gap={2.5}>
                    {/* Same colour the objective's band had on the progress bar */}
                    <Text
                      fontFamily="mono"
                      fontSize="sm"
                      color="fg.muted"
                      w="18px"
                      textAlign="center"
                      borderLeftWidth="3px"
                      borderColor={objectiveColor(index)}
                      pl={2}
                    >
                      {stage.key}
                    </Text>
                    <VStack align="start" gap={0}>
                      <Text fontSize="md" fontWeight="600">{stage.label}</Text>
                      <Text fontSize="xs" fontFamily="mono" color="fg.subtle">
                        {stage.sense === 'max' ? 'maximize' : 'minimize'}
                      </Text>
                    </VStack>
                  </HStack>
                </Table.Cell>
                <Table.Cell><StatusMark stage={stage} /></Table.Cell>
                <Table.Cell textAlign="end" fontFamily="mono" fontSize="md" color="fg.muted">
                  {stage.stageValueText}
                </Table.Cell>
                <Table.Cell textAlign="end" fontFamily="mono" fontSize="md" fontWeight="600">
                  {stage.finalText}
                </Table.Cell>
                <Table.Cell><DeviationCell stage={stage} /></Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </Box>

      <Text
        fontSize="xs"
        color="fg.subtle"
        px={4}
        py={2.5}
        borderTopWidth="1px"
        borderColor="border"
      >
        Percentages are shares of each objective&rsquo;s stage value.
      </Text>
    </Box>
  );
}
