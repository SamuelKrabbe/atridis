import {
  Card, VStack, HStack, Heading, Text, Badge, Button, Separator, Tabs, Box,
  SimpleGrid,
} from '@chakra-ui/react';
import {
  CheckCircle2, CheckCircle, AlertTriangle, Check, FileText,
} from 'lucide-react';
import type { SolverResponse } from '@/types/solver';
import { ResultView } from '@/components/results/ResultView';

const RESULT_TABS = [
  { key: 'solution', label: 'Solution' },
  { key: 'global_results', label: 'Global Results' },
  { key: 'professors_results', label: 'By Professor' },
  { key: 'distribution_results', label: 'Distribution' },
] as const;

export function ResultPanel({
  result, showLogs, onToggleLogs,
}: {
  result: SolverResponse;
  showLogs: boolean;
  onToggleLogs: () => void;
}) {
  const isOptimal = result.status === 'OPTIMAL';
  const isFeasible = result.status === 'FEASIBLE';
  const isSuccess = isOptimal || isFeasible;

  const statusPalette = isOptimal ? 'green' : isFeasible ? 'blue' : 'red';
  const statusMessage = isOptimal
    ? 'Optimal solution found'
    : isFeasible
    ? 'Feasible solution found'
    : 'No feasible solution found';
  const StatusIcon = isSuccess ? CheckCircle : AlertTriangle;

  return (
    <Card.Root variant="outline" shadow="sm">
      <Card.Body>
        <VStack align="stretch" gap={4}>
          <HStack>
            <CheckCircle2 size={20} />
            <Heading size="md">Assignment Results</Heading>
          </HStack>

          <SimpleGrid columns={2} gap={4}>
            <Box>
              <Text fontSize="sm" color="fg.muted">Status</Text>
              <Badge size="lg" colorPalette={statusPalette}>{result.status}</Badge>
            </Box>
            <Box>
              <Text fontSize="sm" color="fg.muted">Solver Time</Text>
              <Text>{result.solver_time}</Text>
            </Box>
          </SimpleGrid>

          <HStack px={3} py={2} bg={`${statusPalette}.subtle`} justify="space-between" borderRadius="md">
            <HStack gap={2} color={`${statusPalette}.500`}>
              <StatusIcon size={14} />
              <Text fontSize="xs" fontWeight="600">{statusMessage}</Text>
            </HStack>

            <Button
              size="xs"
              variant={showLogs ? 'solid' : 'ghost'}
              colorScheme={showLogs ? 'blue' : 'gray'}
              color={showLogs ? 'blue.600' : 'inherit'}
              bg={showLogs ? 'blue.100' : 'transparent'}
              onClick={onToggleLogs}
            >
              {showLogs ? (
                <HStack gap={1}><Check size={11} /> <span>Hide Logs</span></HStack>
              ) : (
                <HStack gap={1}><FileText size={11} /> <span>Show Logs</span></HStack>
              )}
            </Button>
          </HStack>

          {showLogs && (
            <Box
              as="pre"
              p={3}
              borderRadius="md"
              bg="bg.subtle"
              overflowX="auto"
              overflowY="auto"
              maxH="450px"
              fontSize="xs"
              fontFamily="mono"
              whiteSpace="pre-wrap"
            >
              {result.log.join('\n')}
            </Box>
          )}

          <Separator />

          {isSuccess ? (
            <Tabs.Root defaultValue="solution" variant="line" size="sm">
              <Tabs.List>
                {RESULT_TABS.map(t => (
                  <Tabs.Trigger key={t.key} value={t.key}>{t.label}</Tabs.Trigger>
                ))}
                <Tabs.Indicator />
              </Tabs.List>
              {RESULT_TABS.map(t => (
                <Tabs.Content key={t.key} value={t.key} pt={3}>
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
            <Text fontSize="sm" color="fg.muted">
              No solution data available — check the logs above for details.
            </Text>
          )}
        </VStack>
      </Card.Body>
    </Card.Root>
  );
}
