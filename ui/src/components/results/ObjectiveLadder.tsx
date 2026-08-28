import { Box, HStack, VStack, Text, Table, Icon } from '@chakra-ui/react';
import { CircleCheck, CircleDashed, CircleSlash } from 'lucide-react';
import type { JSX } from 'react';
import type { Content } from '@/types/solver';
import { parseCSV, toCSVString } from '@/utils/solverResult';
import { objectiveColor } from '@/utils/progressBar';

type Sense = 'max' | 'min';

// `budget` names the metric carrying the loosen factor: 'percent' is a share of the stage
// best value, 'absolute' is raw objective units. Objective 4 is never loosened — nothing follows
const OBJECTIVES: {
  key: string;
  label: string;
  sense: Sense;
  budget: { metric: string; unit: 'percent' | 'absolute' } | null;
}[] = [
  {
    key: '1', label: 'Global satisfaction', sense: 'max',
    budget: { metric: 'Loosen Factor obj 1 [%]', unit: 'percent' },
  },
  {
    key: '2', label: 'Satisfaction balance', sense: 'max',
    budget: { metric: 'Loosen Factor obj 2 [%]', unit: 'percent' },
  },
  {
    key: '3', label: 'Global fragmentation', sense: 'min',
    budget: { metric: 'Loosen Factor obj 3', unit: 'absolute' },
  },
  { key: '4', label: 'Fragmentation balance', sense: 'min', budget: null },
];

interface Stage {
  key: string;
  label: string;
  sense: Sense;
  status: string | null;
  best: number | null;
  final: number | null;
  bestText: string;
  finalText: string;
  /**
   * Signed distance from the stage best value, in "worse" terms. Negative is possible: a stage
   * that timed out before proving optimality can be beaten by a later one.
   */
  deviation: number | null;
  /** Drift as a share of the stage best value, in percent. */
  deviationPercent: number | null;
  /** How far the loosen factor allowed this stage to deviate, in the objective's own units. */
  allowance: number | null;
  /** The same allowance as a share of the stage best value, in percent. */
  allowancePercent: number | null;
  budgetIsPercent: boolean;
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
    const best = num(metrics[`Best value obj ${key} (${label})`]);
    const final = num(metrics[`Final value obj ${key} (${label})`]);
    const scale = best === null || best === 0 ? null : Math.abs(best);

    const deviation =
      best === null || final === null
        ? null
        : sense === 'max' ? best - final : final - best;

    const factor = budget === null ? null : num(metrics[budget.metric]);
    const allowance =
      factor === null || scale === null
        ? null
        : budget?.unit === 'percent' ? scale * (factor / 100) : factor;

    return {
      key,
      label,
      sense,
      status: statuses[key] ?? null,
      best,
      final,
      bestText: fmt(best),
      finalText: fmt(final),
      deviation,
      deviationPercent: deviation === null || scale === null ? null : (deviation / scale) * 100,
      allowance,
      allowancePercent: allowance === null || scale === null ? null : (allowance / scale) * 100,
      budgetIsPercent: budget?.unit === 'percent',
    };
  });
}

function StatusMark({ status }: { status: string | null }): JSX.Element {
  const optimal = status === 'OPTIMAL';
  // A skipped objective was never optimized, so it must not read like one that
  // ran and settled for a feasible answer
  const skipped = status === 'SKIPPED';
  const icon = optimal ? CircleCheck : skipped ? CircleSlash : CircleDashed;

  return (
    <HStack gap={1.5} title={status ?? 'not reported'}>
      <Icon
        as={icon}
        boxSize={4}
        color={optimal ? 'green.500' : skipped ? 'fg.subtle' : 'blue.500'}
      />
      <Text
        fontSize="sm"
        color={skipped ? 'fg.subtle' : 'fg.muted'}
        textTransform="lowercase"
      >
        {status ? status.toLowerCase() : 'unknown'}
      </Text>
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

  // Headline uses the unit the loosen factor was set in, matching the knob on Solver Setup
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
  if (stages.every(s => s.best === null && s.final === null && s.status === null)) return null;

  const proved = stages.filter(s => s.status === 'OPTIMAL').length;

  return (
    <Box borderWidth="1px" borderColor="border" borderRadius="md" bg="bg.subtle" overflow="hidden">
      <HStack justify="space-between" px={4} py={2.5} borderBottomWidth="1px" borderColor="border">
        <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
          Lexicographic Objectives
        </Text>
        <Text fontSize="sm" color="fg.muted">
          {proved} of {stages.length} proved optimal
        </Text>
      </HStack>

      <Box overflowX="auto">
        <Table.Root size="md" variant="line" minW="780px">
          <Table.Header>
            <Table.Row bg="transparent">
              <Table.ColumnHeader fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
                Objective
              </Table.ColumnHeader>
              <Table.ColumnHeader w="130px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
                Status
              </Table.ColumnHeader>
              <Table.ColumnHeader w="150px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted" textAlign="end">
                Best value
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
                <Table.Cell><StatusMark status={stage.status} /></Table.Cell>
                <Table.Cell textAlign="end" fontFamily="mono" fontSize="md" color="fg.muted">
                  {stage.bestText}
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
    </Box>
  );
}
