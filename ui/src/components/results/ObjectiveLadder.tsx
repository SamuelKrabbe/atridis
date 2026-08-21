import { Box, HStack, VStack, Text, Table, Icon } from '@chakra-ui/react';
import { CircleCheck, CircleDashed } from 'lucide-react';
import type { JSX } from 'react';
import type { Content } from '@/types/solver';
import { parseCSV, toCSVString } from '@/utils/solverResult';

type Sense = 'max' | 'min';

// `budget` names the metric carrying this objective's loosen factor and how to read it:
// 'percent' factors are a share of the stage optimum, 'absolute' ones are raw objective units.
// Objective 4 has no entry — nothing runs after it, so it is never loosened.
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
    key: '2', label: 'Satisfaction balance', sense: 'min',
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
  optimum: number | null;
  final: number | null;
  optimumText: string;
  finalText: string;
  /**
   * Signed distance from the stage optimum, in "worse" terms: positive means this stage gave
   * ground so later stages could improve, negative means a later stage happened to find a
   * better value than this stage's own incumbent (possible whenever the stage ran out of time
   * before proving optimality).
   */
  deviation: number | null;
  /** Drift as a share of the stage optimum, in percent. */
  deviationPercent: number | null;
  /** How far the loosen factor allowed this stage to deviate, in the objective's own units. */
  allowance: number | null;
  /** The same allowance as a share of the stage optimum, in percent. */
  allowancePercent: number | null;
  /** Whether the loosen factor for this objective is expressed as a percentage. */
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
    const optimum = num(metrics[`Optimum value obj ${key} (${label})`]);
    const final = num(metrics[`Final value obj ${key} (${label})`]);
    const scale = optimum === null || optimum === 0 ? null : Math.abs(optimum);

    const deviation =
      optimum === null || final === null
        ? null
        : sense === 'max' ? optimum - final : final - optimum;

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
      optimum,
      final,
      optimumText: fmt(optimum),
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
  return (
    <HStack gap={1.5} title={status ?? 'not reported'}>
      <Icon
        as={optimal ? CircleCheck : CircleDashed}
        boxSize={4}
        color={optimal ? 'green.500' : 'blue.500'}
      />
      <Text fontSize="sm" color="fg.muted" textTransform="lowercase">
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
        <Text fontSize="xs" color="fg.muted">found after this stage ended</Text>
      </VStack>
    );
  }

  // Lead with whichever unit the loosen factor was set in, so the headline matches the knob on
  // the solver setup page; the other unit follows on the detail line.
  const headline = budgetIsPercent && deviationPercent !== null
    ? `${pct(deviationPercent)} worse`
    : `${fmt(deviation)} worse`;

  const share = allowance !== null && allowance > 0 ? Math.min(1, deviation / allowance) : null;

  const detail = allowance === null
    ? 'given up to later stages'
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
  if (stages.every(s => s.optimum === null && s.final === null && s.status === null)) return null;

  const proved = stages.filter(s => s.status === 'OPTIMAL').length;

  return (
    <Box borderWidth="1px" borderColor="border" borderRadius="md" bg="bg.subtle" overflow="hidden">
      <HStack justify="space-between" px={4} py={2.5} borderBottomWidth="1px" borderColor="border">
        <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
          Lexicographic stages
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
                Stage
              </Table.ColumnHeader>
              <Table.ColumnHeader w="130px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted">
                Status
              </Table.ColumnHeader>
              <Table.ColumnHeader w="150px" fontSize="xs" textTransform="uppercase" letterSpacing="wider" color="fg.muted" textAlign="end">
                Optimum value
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
            {stages.map(stage => (
              <Table.Row key={stage.key} bg="transparent">
                <Table.Cell>
                  <HStack gap={2.5}>
                    <Text
                      fontFamily="mono"
                      fontSize="sm"
                      color="fg.muted"
                      w="18px"
                      textAlign="center"
                      borderLeftWidth="2px"
                      borderColor="blue.400"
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
                  {stage.optimumText}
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
