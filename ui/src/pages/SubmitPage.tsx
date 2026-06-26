import { useState, type ReactNode } from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Grid, GridItem,
  NumberInput,
} from '@chakra-ui/react';
import { Play, Download, XCircle } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { downloadBlob } from '@/utils/download';
import { ResultPanel } from '@/components/results/ResultPanel';
import type { SolverResponse } from '@/types/solver';

function SectionLabel({ children }: { children: ReactNode }) {
  return (
    <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wide" color="fg.muted" mb={2}>
      {children}
    </Text>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <Box bg="bg.subtle" border="1px solid" borderColor="border" borderRadius="md" px={4} mb={6}>
      {children}
    </Box>
  );
}

type ParamInputProps = {
  label: string;
  hint?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  formatHint?: (value: number) => string;
};

function ParamInput({ label, hint, value, onChange, min, max, step = 1, formatHint }: ParamInputProps) {
  return (
    <HStack justify="space-between" align="center" py={3}>
      <VStack align="start" gap={0}>
        <Text fontSize="sm" fontWeight="500">{label}</Text>
        {hint && <Text fontSize="xs" color="fg.muted">{hint}</Text>}
      </VStack>
      <VStack align="end" gap={1}>
        <NumberInput.Root
          value={String(value)}
          onValueChange={(e) => onChange(e.valueAsNumber)}
          min={min}
          max={max}
          step={step}
          width="140px"
        >
          <NumberInput.Input />
          <NumberInput.Control>
            <NumberInput.IncrementTrigger />
            <NumberInput.DecrementTrigger />
          </NumberInput.Control>
        </NumberInput.Root>
        {formatHint && (
          <Text fontSize="xs" color="fg.muted">{formatHint(value)}</Text>
        )}
      </VStack>
    </HStack>
  );
}

export default function SubmitPage() {
  // const SOLVER_ENDPOINT = `${import.meta.env.VITE_API_URL}/solve`;
  const SOLVER_ENDPOINT = "/api/solve";

  const { professors, disciplines, sections, preferences, eligibility } = useData();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SolverResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[] | null>(null);
  const [showLogs, setShowLogs] = useState(false);

  // Solver settings
  const [solverMaxTime, setSolverMaxTime] = useState(70);

  // Constraint defaults
  const [maxTeachingOverload, setMaxTeachingOverload] = useState(4); // TO
  const [maxImbalance, setMaxImbalance] = useState(4); // DELTA
  const [maxDisciplineRepetition, setMaxDisciplineRepetition] = useState(2); // DR
  const [maxPdsRepetition, setMaxPdsRepetition] = useState(2); // PDS

  // Objective loosening factors: entered as the actual multiplier the solver
  // applies, not as a percentage — obj1 is (1 − ε), obj2 is (1 + ε).
  const [obj1LoosenFactor, setObj1LoosenFactor] = useState(0.99);
  const [obj2LoosenFactor, setObj2LoosenFactor] = useState(1.05);
  const [obj3LoosenFactor, setObj3LoosenFactor] = useState(2);

  const profKeys = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys = disciplines.map(d => d.Abreviação).filter(Boolean);

  const eligibilityCSV = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const datasets = [
    { label: 'Professors', csv: toCSV(professors), filename: 'professors.csv', count: professors.length },
    { label: 'Disciplines', csv: toCSV(disciplines), filename: 'disciplines.csv', count: disciplines.length },
    { label: 'Sections', csv: toCSV(sections), filename: 'sections.csv', count: sections.length },
    { label: 'Preferences', csv: toCSV(preferences), filename: 'preferences.csv', count: preferences.length },
    { label: 'Eligibility', csv: eligibilityCSV, filename: 'eligibility.csv', count: `${profKeys.length}×${discKeys.length}` },
  ];

  const handleRun = async () => {
    setLoading(true);
    setResult(null);
    setError(null);
    setValidationErrors(null);

    try {
      const formData = new FormData();
      const toBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });
      formData.append('professors', toBlob(toCSV(professors)), 'professors.csv');
      formData.append('disciplines', toBlob(toCSV(disciplines)), 'disciplines.csv');
      formData.append('sections', toBlob(toCSV(sections)), 'sections.csv');
      formData.append('preferences', toBlob(toCSV(preferences)), 'preferences.csv');
      formData.append('eligibility', toBlob(eligibilityCSV), 'eligibility.csv');

      const params = new URLSearchParams({
        solver_max_time: String(solverMaxTime),
        default_max_TO: String(maxTeachingOverload),
        default_max_DELTA: String(maxImbalance),
        default_max_DR: String(maxDisciplineRepetition),
        default_max_PDS: String(maxPdsRepetition),
        loosen_obj1: String(obj1LoosenFactor),
        loosen_obj2: String(obj2LoosenFactor),
        loosen_obj3: String(obj3LoosenFactor),
      });

      const res = await fetch(`${SOLVER_ENDPOINT}?${params.toString()}`, { method: "POST", body: formData });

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
        The optimization model will use the current datasets to generate a feasible or optimal assignment.
      </Text>

      <Separator mb={6} />

      <SectionLabel>Solver Settings</SectionLabel>
      <Panel>
        <ParamInput
          label="Solver Max Time"
          hint="Default: 70s"
          value={solverMaxTime}
          onChange={setSolverMaxTime}
          min={10}
          max={320}
          step={10}
        />
      </Panel>

      <SectionLabel>Constraint Defaults</SectionLabel>
      <Panel>
        <ParamInput
          label="Max Teaching Overload (TO)"
          hint="Default: 4h"
          value={maxTeachingOverload}
          onChange={setMaxTeachingOverload}
          min={0}
          max={8}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max Imbalance (DELTA)"
          hint="Default: 4h"
          value={maxImbalance}
          onChange={setMaxImbalance}
          min={0}
          max={8}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max Discipline Repetition / Year (DR)"
          hint="Default: 2"
          value={maxDisciplineRepetition}
          onChange={setMaxDisciplineRepetition}
          min={1}
          max={4}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max PDS Repetition / Semester (PDS)"
          hint="Default: 2"
          value={maxPdsRepetition}
          onChange={setMaxPdsRepetition}
          min={1}
          max={4}
          step={1}
        />
      </Panel>

      <SectionLabel>Objective Loosening Factors</SectionLabel>
      <Panel>
        <ParamInput
          label="Objective 1"
          hint="Factor applied as 1 − ε"
          value={obj1LoosenFactor}
          onChange={setObj1LoosenFactor}
          min={0}
          max={1}
          step={0.01}
          formatHint={(v) => `${((1 - v) * 100).toFixed(1)}% looser`}
        />
        <Separator />
        <ParamInput
          label="Objective 2"
          hint="Factor applied as 1 + ε"
          value={obj2LoosenFactor}
          onChange={setObj2LoosenFactor}
          min={1}
          step={0.01}
          formatHint={(v) => `${((v - 1) * 100).toFixed(1)}% looser`}
        />
        <Separator />
        <ParamInput
          label="Objective 3"
          hint="Absolute slack"
          value={obj3LoosenFactor}
          onChange={setObj3LoosenFactor}
          min={0}
          step={1}
        />
      </Panel>

      <SectionLabel>Dataset Summary</SectionLabel>
      <Grid templateColumns="1fr 1fr" gap={2} mb={6}>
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
        mb={5}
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
