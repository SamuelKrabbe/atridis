import {
  Card, VStack, HStack, Heading, Text, Badge, Button, Separator, Tabs, Box,
  SimpleGrid, Icon,
} from '@chakra-ui/react';
import {
  CheckCircle2, AlertTriangle, Check, FileText, Terminal, Clock, Activity
} from 'lucide-react';
import type { SolverResponse } from '@/types/solver';
import { ResultView } from '@/components/results/ResultView';
import type { JSX } from 'react';

const RESULT_TABS = [
  { key: 'solution', label: 'Solution' },
  { key: 'global_results', label: 'Global Metrics' },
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
  const statusMessage = isOptimal
    ? 'Mathematical optimum verified successfully.'
    : isFeasible
    ? 'Feasible operation roadmap found within parameters.'
    : 'Model space exhausted. No valid assignment matches constraints.';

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
          
          {/* Header Dashboard Bar */}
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
                style={{ 
                  transition: 'transform 0.25s ease' 
                }}
              />
              {showLogs ? 'Hide Log Streams' : 'Inspect Log Streams'}
            </Button>
          </HStack>

          {/* KPI Executive Scorecard Row */}
          <SimpleGrid columns={{ base: 1, sm: 2 }} gap={4}>
            <Box 
              p={3} bg="bg.subtle" border="1px solid" borderColor="border" 
              borderRadius="md" position="relative" overflow="hidden"
            >
              <HStack justify="space-between">
                <VStack align="start" gap={0}>
                  <Text fontSize="10px" fontFamily="mono" textTransform="uppercase" color="fg.muted">
                    Optimization Engine Status
                  </Text>
                  <Badge size="md" colorPalette={statusPalette} variant="solid" mt={1} fontFamily="mono">
                    {result.status}
                  </Badge>
                </VStack>
                <Icon as={Activity} boxSize={5} color="fg.muted" opacity={0.4} />
              </HStack>
            </Box>

            <Box 
              p={3} bg="bg.subtle" border="1px solid" borderColor="border" 
              borderRadius="md" position="relative" overflow="hidden"
            >
              <HStack justify="space-between">
                <VStack align="start" gap={0}>
                  <Text fontSize="10px" fontFamily="mono" textTransform="uppercase" color="fg.muted">
                    Total Execution Time
                  </Text>
                  <Text fontSize="md" fontWeight="700" mt={0.5} fontFamily="mono" color="fg.important">
                    {typeof result.solver_time === 'number' ? `${Number(result.solver_time).toFixed(3)}s` : String(result.solver_time)}
                  </Text>
                </VStack>
                <Icon as={Clock} boxSize={5} color="fg.muted" opacity={0.4} />
              </HStack>
            </Box>
          </SimpleGrid>

          {/* Context Explainer Alert */}
          <HStack px={4} py={2.5} bg={`${statusPalette}.subtle`} justify="space-between" borderRadius="md" border="1px solid" borderColor={`${statusPalette}.emphasized`}>
            <Text fontSize="xs" fontWeight="500" color={`${statusPalette}.semibold`}>
              {statusMessage}
            </Text>
          </HStack>

          {/* Animated Terminal System Engine Logs Container */}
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

          <Separator />

          {/* Tabs Control Area */}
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
