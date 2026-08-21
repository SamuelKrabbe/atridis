import {
  Card, VStack, HStack, Heading, Text, Badge, Button, Tabs, Box, Icon
} from '@chakra-ui/react';
import {
  CheckCircle2, AlertTriangle, Check, FileText, Terminal
} from 'lucide-react';
import type { SolverResponse } from '@/types/solver';
import { ResultView } from '@/components/results/ResultView';
import type { JSX } from 'react';

const OBJECTIVE_LABELS: Record<string, string> = {
  '1': 'Global satisfaction',
  '2': 'Satisfaction balance',
  '3': 'Global fragmentation',
  '4': 'Fragmentation balance',
};

const RESULT_TABS = [
  { key: 'solution', label: 'Solution' },
  { key: 'execution_time_results', label: 'Execution Time Metrics' },
  { key: 'global_results', label: 'Global Results' },
  { key: 'professors_results', label: 'Professors Results' },
  { key: 'distribution_results', label: 'Distribution Results' },
] as const;

interface ResultPanelProps {
  result: SolverResponse;
  showLogs: boolean;
  onToggleLogs: () => void;
}

export function ResultPanel({ result, showLogs, onToggleLogs }: ResultPanelProps): JSX.Element {
  const isOptimal = result.status === 'OPTIMAL';
  const isFeasible = result.status === 'FEASIBLE';
  const isSuccess = isOptimal || isFeasible;

  const statusPalette = isOptimal ? 'green' : isFeasible ? 'blue' : 'red';

  const objectiveStatuses = Object.entries(result.objective_statuses ?? {}).sort(
    ([a], [b]) => a.localeCompare(b)
  );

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
                as={isSuccess ? CheckCircle2 : AlertTriangle} 
                boxSize={5} 
                color={`${statusPalette}.500`} 
              />
              <Heading size="md">
                Assignment Output Diagnostics
              </Heading>
              <Badge size="md" colorPalette={statusPalette} variant="solid" fontFamily="mono">
                {result.status}
              </Badge>
            </HStack>

            {objectiveStatuses.length > 0 && (
              <HStack gap={1.5} flexWrap="wrap">
                {objectiveStatuses.map(([key, status]) => (
                  <Badge
                    key={key}
                    size="sm"
                    variant="subtle"
                    fontFamily="mono"
                    colorPalette={status === 'OPTIMAL' ? 'green' : 'blue'}
                    title={OBJECTIVE_LABELS[key] ?? `Objective ${key}`}
                  >
                    {`obj ${key}: ${status}`}
                  </Badge>
                ))}
              </HStack>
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
              {showLogs ? 'Hide Execution Log' : 'Inspect Execution Log'}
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
                  Raw Framework Standard Output Stream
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

          {isSuccess ? (
            <Tabs.Root defaultValue="solution" variant="enclosed" size="sm">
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
                No solution matrix data structures available. Inspect technical console logs for failure trace diagnostics.
              </Text>
            </Box>
          )}
        </VStack>
      </Card.Body>
    </Card.Root>
  );
}
