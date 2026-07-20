import { useState, useEffect, useRef, type ReactNode, type Dispatch, type SetStateAction, type ChangeEvent } from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, NumberInput, Icon,
} from '@chakra-ui/react';
import { XCircle, Upload, FileSpreadsheet, Trash2, CheckCircle2 } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { toaster } from '@/components/ui/toaster';
import type { FastApiErrorResponse } from '@/types/solver';
import type { EvaluationResponse } from '@/types/solver';
import { EvaluationResultPanel } from '@/components/results/EvaluationResultPanel';
import type { Class, Discipline, Preference, Professor } from '@/types';

if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key) => {
      if (key.startsWith('eval_')) sessionStorage.removeItem(key);
    });
  }
}

function usePersistentState<T>(key: string, initialValue: T): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    if (typeof window === 'undefined') return initialValue;
    try {
      const item = sessionStorage.getItem(key);
      return item ? JSON.parse(item) : initialValue;
    } catch (error) {
      console.error(`Error reading sessionStorage key "${key}":`, error);
      return initialValue;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (state === null || state === undefined) {
        sessionStorage.removeItem(key);
      } else {
        sessionStorage.setItem(key, JSON.stringify(state));
      }
    } catch (error) {
      console.error(`Error setting sessionStorage key "${key}":`, error);
    }
  }, [key, state]);

  return [state, setState];
}

function ClassLabel({ children }: { children: ReactNode }) {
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

function ErrorBanner({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box my={4} border="1px solid" borderColor="red.300" borderRadius="md" overflow="hidden" role="alert" aria-live="assertive">
      <HStack px={3} py={2} bg="red.subtle" borderBottom="1px solid" borderColor="red.200">
        <XCircle size={15} className="text-red-500 shrink-0" />
        <Text fontSize="xs" fontWeight="600" color="red.600" letterSpacing="tight">{title}</Text>
      </HStack>
      <Box p={3} bg="bg.panel">{children}</Box>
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
};

function ParamInput({ label, hint, value, onChange, min, max, step = 1 }: ParamInputProps) {
  return (
    <HStack justify="space-between" align="center" py={3}>
      <VStack align="start" gap={0}>
        <Text fontSize="sm" fontWeight="500">{label}</Text>
        {hint && <Text fontSize="xs" color="fg.muted">{hint}</Text>}
      </VStack>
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
    </HStack>
  );
}

export function EvaluationPage() {
  const EVAL_ENDPOINT = "/api/evaluate";
  const { professors, disciplines, classes, preferences, eligibility } = useData();
  
  const [loading, setLoading] = useState(false);
  const [solutionFile, setSolutionFile] = useState<File | null>(null);

  // Persisted execution outputs
  const [result, setResult] = usePersistentState<EvaluationResponse | null>('eval_result', null);
  const [error, setError] = usePersistentState<string | null>('eval_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<string[] | null>('eval_val_errors', null);
  const [showLogs, setShowLogs] = usePersistentState<boolean>('eval_show_logs', false);

  // Persisted notification flags
  const [notifiedResult, setNotifiedResult] = usePersistentState<boolean>('eval_notified_res', false);
  const [notifiedVal, setNotifiedVal] = usePersistentState<boolean>('eval_notified_val', false);
  const [notifiedErr, setNotifiedErr] = usePersistentState<boolean>('eval_notified_err', false);

  // Persisted constraint defaults
  const [maxTeachingOverload, setMaxTeachingOverload] = usePersistentState<number>('eval_max_to', 4);
  const [maxImbalance, setMaxImbalance] = usePersistentState<number>('eval_max_delta', 4);
  const [maxDisciplineRepetition, setMaxDisciplineRepetition] = usePersistentState<number>('eval_max_dr', 2);
  const [maxPdsRepetition, setMaxPdsRepetition] = usePersistentState<number>('eval_max_pds', 2);

  const profKeys = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scrollToBottom = () => {
    setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  useEffect(() => {
    if (result && !notifiedResult) {
      toaster.create({
        title: "Evaluation Completed",
        description: "The evaluation engine successfully verified your assignment.",
        type: "success",
        duration: 5000,
        closable: true,
      });
      setNotifiedResult(true);
      scrollToBottom();
    }
  }, [result, notifiedResult, setNotifiedResult]);

  useEffect(() => {
    if (validationErrors && validationErrors.length > 0 && !notifiedVal) {
      toaster.create({
        title: "Validation Failed",
        description: "Data validation checks failed. Please review the errors below.",
        type: "error",
        duration: 5000,
        closable: true,
      });
      setNotifiedVal(true);
      scrollToBottom();
    }
  }, [validationErrors, notifiedVal, setNotifiedVal]);

  useEffect(() => {
    if (error && !notifiedErr) {
      toaster.create({
        title: "System Error",
        description: "An unexpected error occurred. Please check the diagnostics below.",
        type: "error",
        duration: 5000,
        closable: true,
      });
      setNotifiedErr(true);
      scrollToBottom();
    }
  }, [error, notifiedErr, setNotifiedErr]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSolutionFile(e.target.files[0]);
      setResult(null);
      setError(null);
      setValidationErrors(null);
    }
  };

  const handleRun = async () => {
    if (!solutionFile) {
      setError("Please select a solution CSV file to evaluate.");
      return;
    }

    setLoading(true);
    setResult(null);
    setError(null);
    setValidationErrors(null);
    setNotifiedResult(false);
    setNotifiedVal(false);
    setNotifiedErr(false);

    try {
      const formData = new FormData();
      const toBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });

      formData.append('professors', toBlob(toCSV<Professor>(professors)), 'professors.csv');
      formData.append('disciplines', toBlob(toCSV<Discipline>(disciplines)), 'disciplines.csv');
      formData.append('classes', toBlob(toCSV<Class>(classes)), 'classes.csv');
      formData.append('preferences', toBlob(toCSV<Preference>(preferences)), 'preferences.csv');
      formData.append('eligibility', toBlob(eligibilityCSV), 'eligibility.csv');
      formData.append('solution', solutionFile);

      const params = new URLSearchParams({
        default_max_TO: String(maxTeachingOverload),
        default_max_DELTA: String(maxImbalance),
        default_max_DR: String(maxDisciplineRepetition),
        default_max_PDS: String(maxPdsRepetition),
      });

      const res = await fetch(`${EVAL_ENDPOINT}?${params.toString()}`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        let errorPayload: FastApiErrorResponse;
        try {
          errorPayload = await res.json();
        } catch {
          throw new Error(`HTTP ${res.status}: ${res.statusText}`);
        }

        const detail = errorPayload.detail;
        if (res.status === 422 && detail && typeof detail === 'object' && 'errors' in detail) {
          setValidationErrors(detail.errors);
          return;
        }
        if (res.status === 422 && detail && typeof detail === 'object' && 'details' in detail && typeof detail.details === 'string') {
          setValidationErrors(detail.details.split("\n"));
          return;
        }
        if (typeof detail === "string") throw new Error(detail);
        
        throw new Error(`An unexpected error occurred (HTTP ${res.status})`);
      }

      const data: EvaluationResponse = await res.json();
      setResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box px={6} py={3} maxW="1800px">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={1}>Solution Evaluation</Heading>
      <Text fontSize="sm" color="fg.muted" mb={6}>
        Upload an existing assignment CSV to verify constraints and compute objective scores.
      </Text>

      <Separator mb={6} />

      <ClassLabel>Solution File</ClassLabel>
      <Box bg="bg.subtle" border="1px dashed" borderColor="border.emphasized" borderRadius="md" p={6} mb={6} textAlign="center">
        <input
          type="file"
          accept=".csv"
          ref={fileInputRef}
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        {!solutionFile ? (
          <VStack gap={2}>
            <Icon as={Upload} boxSize={8} color="fg.muted" />
            <Text fontSize="sm" fontWeight="500">Select a Solution CSV</Text>
            <Text fontSize="xs" color="fg.muted">Upload an assignment file with assigned professors to evaluate</Text>
            <Button size="sm" variant="outline" mt={2} onClick={() => fileInputRef.current?.click()}>
              Browse File
            </Button>
          </VStack>
        ) : (
          <HStack justify="space-between" bg="bg.panel" p={3} borderRadius="md" border="1px solid" borderColor="border">
            <HStack gap={3}>
              <Icon as={FileSpreadsheet} boxSize={6} color="green.500" />
              <VStack align="start" gap={0}>
                <Text fontSize="sm" fontWeight="600">{solutionFile.name}</Text>
                <Text fontSize="xs" color="fg.muted">{(solutionFile.size / 1024).toFixed(1)} KB</Text>
              </VStack>
            </HStack>
            <Button size="sm" variant="ghost" colorPalette="red" onClick={() => setSolutionFile(null)}>
              <Trash2 size={16} />
            </Button>
          </HStack>
        )}
      </Box>

      <ClassLabel>Constraint Defaults</ClassLabel>
      <Panel>
        <ParamInput label="Max Teaching Overload (TO)" hint="Default: 4h" value={maxTeachingOverload} onChange={setMaxTeachingOverload} min={0} />
        <Separator />
        <ParamInput label="Max Imbalance (DELTA)" hint="Default: 4h" value={maxImbalance} onChange={setMaxImbalance} min={0} />
        <Separator />
        <ParamInput label="Max Discipline Repetition / Year (DR)" hint="Default: 2" value={maxDisciplineRepetition} onChange={setMaxDisciplineRepetition} min={1} />
        <Separator />
        <ParamInput label="Max PDS Repetition / Semester (PDS)" hint="Default: 2" value={maxPdsRepetition} onChange={setMaxPdsRepetition} min={1} />
      </Panel>

      <Button size="lg" width="100%" mb={5} colorPalette="blue" onClick={handleRun} disabled={loading || !solutionFile}>
        {loading ? <><Spinner size="sm" /> Evaluating…</> : <><CheckCircle2 size={16} /> Evaluate Solution</>}
      </Button>

      <div ref={bottomRef} style={{ paddingBottom: '1px' }} />

      {result && (
        <EvaluationResultPanel 
          result={result} 
          showLogs={showLogs} 
          onToggleLogs={() => setShowLogs(prev => !prev)} 
        />
      )}

      {validationErrors && validationErrors.length > 0 && (
        <ErrorBanner title={`Found ${validationErrors.length} constraint violation(s) or error(s)`}>
          <VStack align="stretch" gap={1.5}>
            {validationErrors.map((msg, i) => (
              <HStack key={i} align="start" gap={2}>
                <Text fontSize="xs" color="red.500" fontWeight="bold">•</Text>
                <Text fontSize="xs" color="fg.error" flex="1" fontFamily="mono">{msg}</Text>
              </HStack>
            ))}
          </VStack>
        </ErrorBanner>
      )}

      {error && (
        <ErrorBanner title="Evaluation Error">
          <Text fontFamily="mono" fontSize="xs" color="fg.error" whiteSpace="pre-wrap" wordBreak="break-word">{error}</Text>
        </ErrorBanner>
      )}
    </Box>
  );
}
