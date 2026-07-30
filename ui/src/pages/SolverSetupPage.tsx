import {
  useState,
  useEffect,
  useRef,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
  type JSX,
} from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, NumberInput, Icon,
} from '@chakra-ui/react';
import { XCircle, Play } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { ResultPanel } from '@/components/results/ResultPanel';
import { toaster } from '@/components/ui/toaster';
import type { 
  FastApiErrorResponse, 
  SolverResponse, 
  SolveSubmitResponse, 
  SolveJobStatusResponse 
} from '@/types/solver';
import type { Class, Discipline, Preference, Professor } from '@/types';

if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key: string) => {
      if (key.startsWith('solver_')) {
        sessionStorage.removeItem(key);
      }
    });
  }
}

function usePersistentState<T>(
  key: string,
  initialValue: T
): [T, Dispatch<SetStateAction<T>>] {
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

function ClassLabel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Text
      fontSize="xs"
      fontFamily="mono"
      textTransform="uppercase"
      letterSpacing="wide"
      color="fg.muted"
      mb={2}
    >
      {children}
    </Text>
  );
}

function Panel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Box bg="bg.subtle" border="1px solid" borderColor="border" borderRadius="md" px={4} mb={6}>
      {children}
    </Box>
  );
}

type ErrorBannerProps = {
  title: string;
  children: ReactNode;
};

function ErrorBanner({ title, children }: ErrorBannerProps): JSX.Element {
  return (
    <Box
      my={4}
      border="1px solid"
      borderColor="red.300"
      borderRadius="md"
      overflow="hidden"
      role="alert"
      aria-live="assertive"
    >
      <HStack px={3} py={2} bg="red.subtle" borderBottom="1px solid" borderColor="red.200">
        <XCircle size={15} className="text-red-500 shrink-0" />
        <Text fontSize="xs" fontWeight="600" color="red.600" letterSpacing="tight">
          {title}
        </Text>
      </HStack>
      <Box p={3} bg="bg.panel">
        {children}
      </Box>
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

function ParamInput({
  label,
  hint,
  value,
  onChange,
  min,
  max,
  step = 1,
  formatHint,
}: ParamInputProps): JSX.Element {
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

export function SolverSetupPage(): JSX.Element {
  const SOLVER_ENDPOINT = "/api/solve";

  const { professors, disciplines, classes, preferences, eligibility } = useData();
  
  // Track long-running solver jobs
  const [activeJobId, setActiveJobId] = usePersistentState<string | null>('solver_job_id', null);
  const [jobStatus, setJobStatus] = useState<string>('PENDING');

  // Initialize loading based on whether an unfinished job was saved in storage
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem('solver_job_id');
      return !!stored && stored !== 'null';
    }
    return false;
  });

  // Persisted execution outputs
  const [result, setResult] = usePersistentState<SolverResponse | null>('solver_result', null);
  const [error, setError] = usePersistentState<string | null>('solver_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<string[] | null>(
    'solver_val_errors',
    null
  );
  const [showLogs, setShowLogs] = usePersistentState<boolean>('solver_show_logs', false);

  // Persisted notification flags to prevent toast spam when switching tabs
  const [notifiedResult, setNotifiedResult] = usePersistentState<boolean>(
    'solver_notified_res',
    false
  );
  const [notifiedVal, setNotifiedVal] = usePersistentState<boolean>('solver_notified_val', false);
  const [notifiedErr, setNotifiedErr] = usePersistentState<boolean>('solver_notified_err', false);

  // Persisted solver settings
  const [solverMaxTime, setSolverMaxTime] = usePersistentState<number>('solver_max_time', 70);
  // Ref to track previous solverMaxTime value to prevent toast spamming
  const prevSolverMaxTimeRef = useRef<number>(solverMaxTime);

  // Persisted constraint defaults
  const [maxTeachingOverload, setMaxTeachingOverload] = usePersistentState<number>(
    'solver_max_to',
    4
  );
  const [maxImbalance, setMaxImbalance] = usePersistentState<number>('solver_max_delta', 4);
  const [maxDisciplineRepetition, setMaxDisciplineRepetition] = usePersistentState<number>(
    'solver_max_dr',
    2
  );
  const [maxPdsRepetition, setMaxPdsRepetition] = usePersistentState<number>('solver_max_pds', 2);

  // Persisted objective loosening factors
  const [obj1LoosenFactor, setObj1LoosenFactor] = usePersistentState<number>(
    'solver_obj1_factor',
    0.99
  );
  const [obj2LoosenFactor, setObj2LoosenFactor] = usePersistentState<number>(
    'solver_obj2_factor',
    1.05
  );
  const [obj3LoosenFactor, setObj3LoosenFactor] = usePersistentState<number>(
    'solver_obj3_factor',
    2
  );

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV: string = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollRef = useRef<boolean>(false);

  const scrollToBottom = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      pendingScrollRef.current = true;
      return;
    }

    setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  useEffect(() => {
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'visible' && pendingScrollRef.current) {
        pendingScrollRef.current = false;
        setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // Warn when user changes solver time below 70s
  useEffect(() => {
    if (solverMaxTime < 70 && prevSolverMaxTimeRef.current >= 70) {
      toaster.create({
        title: "Short Time Limit Warning",
        description: "Setting solver max time below 70 seconds may cause the optimization engine to produce suboptimal assignments.",
        type: "warning",
        duration: 5000,
        closable: true,
      });
    }
    prevSolverMaxTimeRef.current = solverMaxTime;
  }, [solverMaxTime]);

  // Synchronize background polling with active job state
  useEffect(() => {
    if (!activeJobId) return;

    let isSubscribed = true;

    const pollJobStatus = async () => {
      try {
        const res = await fetch(`${SOLVER_ENDPOINT}/status/${activeJobId}`);
        if (!res.ok) {
          throw new Error(`Failed to fetch job status (HTTP ${res.status})`);
        }

        const data: SolveJobStatusResponse = await res.json();
        if (!isSubscribed) return;

        setJobStatus(data.status);

        if (data.status === 'COMPLETED' && data.data) {
          setResult(data.data);
          setActiveJobId(null);
          setLoading(false);
        } else if (data.status === 'FAILED') {
          setError(data.error || 'Optimization solver failed.');
          setActiveJobId(null);
          setLoading(false);
        }
      } catch (e: unknown) {
        if (!isSubscribed) return;
        setError(e instanceof Error ? e.message : String(e));
        setActiveJobId(null);
        setLoading(false);
      }
    };

    // Immediate poll check
    pollJobStatus();

    // Poll every 3 seconds
    const interval = setInterval(pollJobStatus, 3000);

    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [activeJobId, setActiveJobId, setError, setResult]);

  useEffect(() => {
    if (result && !notifiedResult) {
      toaster.create({
        title: "Optimization Completed",
        description: "The optimization engine successfully generated your assignment.",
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

  const handleRun = async (): Promise<void> => {
    setLoading(true);
    setResult(null);
    setError(null);
    setValidationErrors(null);
    setJobStatus('PENDING');
    
    setNotifiedResult(false);
    setNotifiedVal(false);
    setNotifiedErr(false);

    if (solverMaxTime < 70) {
      toaster.create({
        title: "Running with Reduced Time Limit",
        description: `Solver time is set to ${solverMaxTime}s (below recommended 70s threshold).`,
        type: "warning",
        duration: 5000,
        closable: true,
      });
    }

    try {
      const formData: FormData = new FormData();
      const toBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });

      formData.append('professors', toBlob(toCSV<Professor>(professors)), 'professors.csv');
      formData.append('disciplines', toBlob(toCSV<Discipline>(disciplines)), 'disciplines.csv');
      formData.append('classes', toBlob(toCSV<Class>(classes)), 'classes.csv');
      formData.append('preferences', toBlob(toCSV<Preference>(preferences)), 'preferences.csv');
      formData.append('eligibility', toBlob(eligibilityCSV), 'eligibility.csv');

      const params: URLSearchParams = new URLSearchParams({
        solver_max_time: String(solverMaxTime),
        default_max_TO: String(maxTeachingOverload),
        default_max_DELTA: String(maxImbalance),
        default_max_DR: String(maxDisciplineRepetition),
        default_max_PDS: String(maxPdsRepetition),
        loosen_obj1: String(obj1LoosenFactor),
        loosen_obj2: String(obj2LoosenFactor),
        loosen_obj3: String(obj3LoosenFactor),
      });

      const res: Response = await fetch(`${SOLVER_ENDPOINT}?${params.toString()}`, { 
        method: "POST", 
        body: formData 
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
          setLoading(false);
          return;
        }

        if (res.status === 422 && Array.isArray(detail)) {
          const pydanticErrors: string[] = detail.map(
            (err) => `${err.loc.join(" -> ")}: ${err.msg}`
          );
          setValidationErrors(pydanticErrors);
          setLoading(false);
          return;
        }

        if (typeof detail === "string") {
          throw new Error(detail);
        }

        const fallbackMessage = 
          detail && typeof detail === 'object' && 'message' in detail
            ? detail.message 
            : `An unexpected error occurred (HTTP ${res.status})`;

        throw new Error(fallbackMessage);
      }

      // 202 Accepted response containing job_id
      const data: SolveSubmitResponse = await res.json();
      setActiveJobId(data.job_id);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
      setLoading(false);
    }
  };

  return (
    <Box px={6} py={3} maxW="1800px">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={1}>
        Solver Configuration
      </Heading>
      <Text fontSize="sm" color="fg.muted" mb={6}>
        Configure search timeouts, structural bounds, and objective relaxation metrics.
      </Text>

      <Separator mb={6} />

      <ClassLabel>Execution Scope</ClassLabel>
      <Panel>
        <ParamInput
          label="Solver Max Time"
          hint="Search window cutoff threshold (Default: 70s)"
          value={solverMaxTime}
          onChange={setSolverMaxTime}
          min={0}
          step={10}
        />
      </Panel>

      <ClassLabel>Constraint Bounds</ClassLabel>
      <Panel>
        <ParamInput
          label="Max Teaching Overload (TO)"
          hint="Default: 4h"
          value={maxTeachingOverload}
          onChange={setMaxTeachingOverload}
          min={0}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max Imbalance (DELTA)"
          hint="Default: 4h"
          value={maxImbalance}
          onChange={setMaxImbalance}
          min={0}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max Discipline Repetition / Year (DR)"
          hint="Default: 2"
          value={maxDisciplineRepetition}
          onChange={setMaxDisciplineRepetition}
          min={1}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max PDS Repetition / Semester (PDS)"
          hint="Default: 2"
          value={maxPdsRepetition}
          onChange={setMaxPdsRepetition}
          min={1}
          step={1}
        />
      </Panel>

      <ClassLabel>Objective Relaxation Factors</ClassLabel>
      <Panel>
        <ParamInput
          label="Objective 1 (Satisfaction Factor)"
          hint="Applied parameter ceiling bound: 1 − ε"
          value={obj1LoosenFactor}
          onChange={setObj1LoosenFactor}
          min={0}
          max={1}
          step={0.01}
          formatHint={(v: number) => `${((1 - v) * 100).toFixed(1)}% slack`}
        />
        <Separator />
        <ParamInput
          label="Objective 2 (Balance Variance)"
          hint="Applied parameter flooring bound: 1 + ε"
          value={obj2LoosenFactor}
          onChange={setObj2LoosenFactor}
          min={1}
          step={0.01}
          formatHint={(v: number) => `${((v - 1) * 100).toFixed(1)}% slack`}
        />
        <Separator />
        <ParamInput
          label="Objective 3 (Fragmentation Slack)"
          hint="Absolute structural fallback window gap"
          value={obj3LoosenFactor}
          onChange={setObj3LoosenFactor}
          min={0}
          step={1}
        />
      </Panel>

      <Button
        size="lg"
        width="100%"
        mb={5}
        colorPalette="green"
        onClick={handleRun}
        disabled={loading}
      >
        {loading ? (
          <>
            <Spinner size="sm" /> 
            {jobStatus === 'RUNNING' 
              ? 'Running…' 
              : 'Queued in Background…'}
          </>
        ) : (
          <><Icon as={Play} boxSize={4} /> Run Solver</>
        )}
      </Button>

      <div ref={bottomRef} style={{ paddingBottom: '1px' }} />

      {result && (
        <ResultPanel
          result={result}
          showLogs={showLogs}
          onToggleLogs={() => setShowLogs(prev => !prev)}
        />
      )}

      {validationErrors && validationErrors.length > 0 && (
        <ErrorBanner 
          title={`Found ${validationErrors.length} validation rule conflict(s)`}
        >
          <VStack align="stretch" gap={1.5}>
            {validationErrors.map((msg: string, i: number) => (
              <HStack key={i} align="start" gap={2}>
                <Text fontSize="xs" color="red.500" fontWeight="bold" lineHeight="tall">
                  •
                </Text>
                <Text fontSize="xs" color="fg.error" flex="1" lineHeight="tall" fontFamily="mono">
                  {msg}
                </Text>
              </HStack>
            ))}
          </VStack>
        </ErrorBanner>
      )}

      {error && (
        <ErrorBanner title="Solver Execution Failure">
          <Text 
            fontFamily="mono" 
            fontSize="xs" 
            color="fg.error" 
            whiteSpace="pre-wrap" 
            wordBreak="break-word"
          >
            {error}
          </Text>
        </ErrorBanner>
      )}
    </Box>
  );
}
