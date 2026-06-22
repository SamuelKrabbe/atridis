import { useState } from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Grid, GridItem,
  NumberInput,
} from '@chakra-ui/react';
import { Play, Download, XCircle } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { toCSV } from '@/utils/csv';
import { buildCanTeachCSV } from '@/utils/canTeach';
import { downloadBlob } from '@/utils/download';
import { ResultPanel } from '@/components/results/ResultPanel';
import type { SolverResponse } from '@/types/solver';

export default function SubmitPage() {
  // const SOLVER_ENDPOINT = `${import.meta.env.VITE_API_URL}/solve`;
  const SOLVER_ENDPOINT = "/api/solve";

  const { professors, disciplines, classes, preferences, canTeach } = useData();
  const [loading, setLoading] = useState(false);
  const [solverMaxTime, setSolverMaxTime] = useState<number>(60.0);
  const [result, setResult] = useState<SolverResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[] | null>(null);

  const [showLogs, setShowLogs] = useState(false);

  const profKeys = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys = disciplines.map(d => d.Abreviação).filter(Boolean);

  const canTeachCSV = buildCanTeachCSV(canTeach, profKeys, discKeys);

  const datasets = [
    { label: 'Professors', csv: toCSV(professors), filename: 'professors.csv', count: professors.length },
    { label: 'Disciplines', csv: toCSV(disciplines), filename: 'disciplines.csv', count: disciplines.length },
    { label: 'Classes', csv: toCSV(classes), filename: 'classes.csv', count: classes.length },
    { label: 'Preferences', csv: toCSV(preferences), filename: 'preferences.csv', count: preferences.length },
    { label: 'Can-Teach', csv: canTeachCSV, filename: 'can_teach_bin_matrix.csv', count: `${profKeys.length}×${discKeys.length}` },
  ];

  const handleRun = async () => {
    setLoading(true);
    setResult(null);
    setError(null);
    setValidationErrors(null);

    try {
      const formData = new FormData();
      const toBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });
      formData.append('professors',            toBlob(toCSV(professors)),  'professors.csv');
      formData.append('disciplines',           toBlob(toCSV(disciplines)), 'disciplines.csv');
      formData.append('classes',               toBlob(toCSV(classes)),     'classes.csv');
      formData.append('preferences',           toBlob(toCSV(preferences)), 'preferences.csv');
      formData.append('can_teach_bin_matrix',  toBlob(canTeachCSV),        'can_teach_bin_matrix.csv');

      const res = await fetch(`${SOLVER_ENDPOINT}?solver_max_time=${solverMaxTime}`, { method: "POST", body: formData });

      if (res.status === 422) {
        const body = await res.json();
        setValidationErrors(body.detail.errors as string[]);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      const data: SolverResponse = await res.json();
      setResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box p={6} maxW="auto">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={1}>Generate Assignment</Heading>
      <Text fontSize="sm" color="fg.muted" mb={6}>
        The optimization model will use the current datasets to generate a feasible or optimal professor assignment.
      </Text>

      <Separator mb={5} />

      <HStack justify="space-between" align="end" my={4}>
        <VStack align="start" gap={0}>
          <Text fontSize="sm" fontWeight="500">Solver Max Time</Text>
          <Text fontSize="xs" color="fg.muted">Recommended: at least 40s</Text>
        </VStack>

        <NumberInput.Root
          value={String(solverMaxTime)}
          onValueChange={(e) => setSolverMaxTime(e.valueAsNumber)}
          min={10}
          max={300}
          step={10}
          width="140px"
        >
          <NumberInput.Input />
          <NumberInput.Control>
            <NumberInput.IncrementTrigger />
            <NumberInput.DecrementTrigger />
          </NumberInput.Control>
        </NumberInput.Root>
      </HStack>

      {/* Data summary */}
      <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wide" color="fg.muted" mb={3}>
        Dataset Summary
      </Text>
      <Grid templateColumns="1fr 1fr" gap={2}>
        {datasets.map(d => (
          <GridItem key={d.filename}>
            <HStack
              justify="space-between" px={3} py={2}
              bg="bg.subtle" border="1px solid" borderColor="border"
              borderRadius="md"
            >
              <VStack align="start" gap={0}>
                <Text fontSize="xs" color="fg.muted">{d.label}</Text>
                <Text fontSize="sm" fontFamily="mono" fontWeight="500" color="blue.500">{d.count}</Text>
              </VStack>
              <Button
                size="xs" variant="ghost"
                onClick={() => downloadBlob(d.csv, d.filename)}
                title={`Download ${d.filename}`}
              >
                <Download size={12} />
              </Button>
            </HStack>
          </GridItem>
        ))}
      </Grid>

      <Button
        size="lg"
        width="100%"
        my={5}
        colorPalette="blue"
        onClick={handleRun} 
        disabled={loading}
      >
        {loading ? <><Spinner size="sm" /> Generating…</> : <><Play size={16} /> Generate Assignment</>}
      </Button>

      {result && (
        <ResultPanel result={result} showLogs={showLogs} onToggleLogs={() => setShowLogs(prev => !prev)} />
      )}

      {validationErrors && validationErrors.length > 0 && (
        <Box mt={4} border="1px solid" borderColor="red.300" borderRadius="md" overflow="hidden">
          <HStack px={3} py={2} bg="red.subtle">
            <XCircle size={14} color="var(--chakra-colors-red-500)" />
            <Text fontSize="xs" fontWeight="600" color="red.500">
              Found {validationErrors.length} issue{validationErrors.length > 1 ? "s" : ""} in your data
            </Text>
          </HStack>
          <VStack align="stretch" gap={1} p={3}>
            {validationErrors.map((msg, i) => (
              <HStack key={i} align="start" gap={2}>
                <Text fontSize="xs" color="red.400">•</Text>
                <Text fontSize="xs" color="red.400">{msg}</Text>
              </HStack>
            ))}
          </VStack>
        </Box>
      )}

      {error && (
        <Box mt={4} border="1px solid" borderColor="red.300" borderRadius="md" overflow="hidden">
          <HStack px={3} py={2} bg="red.subtle">
            <XCircle size={14} color="var(--chakra-colors-red-500)" />
            <Text fontSize="xs" fontWeight="600" color="red.500">Error</Text>
          </HStack>
          <Box p={3} fontFamily="mono" fontSize="xs" color="red.400">{error}</Box>
        </Box>
      )}
    </Box>
  );
}
