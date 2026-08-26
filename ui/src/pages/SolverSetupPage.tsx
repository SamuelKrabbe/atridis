import {
  useState,
  useEffect,
  useRef,
  type ReactNode,
  type JSX,
} from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, NumberInput, Icon,
} from '@chakra-ui/react';
import { Play, ArrowRightToLine } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { ResultPanel } from '@/components/results/ResultPanel';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { toaster } from '@/components/ui/toaster-instance';
import { ErrorBanner } from '@/components/ErrorBanner';
import { describeException, readApiError, type ApiFailure } from '@/utils/apiError';
import {
  parseErrorLocation,
  DATA_TAB_LABELS,
  type DataTabId,
  type ErrorLocation,
} from '@/utils/errorLocation';
import {
  getReadinessIssues,
  hasBlockingIssues,
  isDatasetEmpty,
  type ReadinessIssue,
} from '@/utils/dataReadiness';
import type {
  SolverResponse,
  SolveSubmitResponse,
  SolveJobStatusResponse
} from '@/types/solver';
import type { Class, Discipline, Preference, Professor } from '@/types';

// A reload means "start over", so it also drops any job still running on the server
// Tab switches, which remount this page, keep their state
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

/** The row a jump is currently rendering, so the button that asked for it can show a spinner. */
type PendingJump = { tab: DataTabId; line: number } | null;

interface SolverSetupPageProps {
  onGoToLine: (tab: DataTabId, line: number) => void;
  pendingJump: PendingJump;
}

/**
 * Jump buttons for the row(s) a validation message names. Renders nothing for the messages
 * that point at no single row, such as the V1-V6 bound checks.
 */
function GoToRowButtons({
  message,
  onGoToLine,
  pendingJump,
}: {
  message: string;
  onGoToLine: (tab: DataTabId, line: number) => void;
  pendingJump: PendingJump;
}): JSX.Element | null {
  const location: ErrorLocation | null = parseErrorLocation(message);
  if (!location) return null;

  const sheetLabel: string = DATA_TAB_LABELS[location.sheet];

  return (
    <>
      {location.lines.map((line: number) => (
        <Button
          key={line}
          size="2xs"
          variant="outline"
          colorPalette="red"
          fontFamily="mono"
          flexShrink={0}
          loading={pendingJump?.tab === location.sheet && pendingJump.line === line}
          title={`Open ${sheetLabel} at CSV line ${line}`}
          onClick={() => onGoToLine(location.sheet, line)}
        >
          <Icon as={ArrowRightToLine} boxSize={3} />
          {sheetLabel} L{line}
        </Button>
      ))}
    </>
  );
}

export function SolverSetupPage({
  onGoToLine,
  pendingJump,
}: SolverSetupPageProps): JSX.Element {
  const SOLVER_ENDPOINT = "/api/solve";

  const {
    professors, disciplines, classes, preferences, eligibility,
    maxTeachingOverload, setMaxTeachingOverload,
    maxImbalance, setMaxImbalance,
    maxDisciplineRepetition, setMaxDisciplineRepetition,
    maxPdsRepetition, setMaxPdsRepetition,
  } = useData();

  const [activeJobId, setActiveJobId] = usePersistentState<string | null>('solver_job_id', null);
  const [jobStatus, setJobStatus] = useState<string>('PENDING');

  // A job id left in storage means a solve is still running, so the page must come back up
  // loading instead of idle
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem('solver_job_id');
      return !!stored && stored !== 'null';
    }
    return false;
  });

  const [result, setResult] = usePersistentState<SolverResponse | null>('solver_result', null);
  const [error, setError] = usePersistentState<string | null>('solver_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<string[] | null>(
    'solver_val_errors',
    null
  );
  const [showLogs, setShowLogs] = usePersistentState<boolean>('solver_show_logs', false);

  // Remounting on every tab switch would otherwise re-scroll and re-toast
  const [scrolledToResult, setScrolledToResult] = usePersistentState<boolean>(
    'solver_scrolled_res',
    false
  );
  const [notifiedVal, setNotifiedVal] = usePersistentState<boolean>('solver_notified_val', false);
  const [notifiedErr, setNotifiedErr] = usePersistentState<boolean>('solver_notified_err', false);

  const [solverMaxTime, setSolverMaxTime] = usePersistentState<number>('solver_max_time', 70);

  const [obj1LoosenFactor, setObj1LoosenFactor] = usePersistentState<number>(
    'solver_obj1_factor',
    0.99
  );
  // Key bumped to _v2: objective 2 turned into a maximization, so its factor moved from a
  // >1 multiplier to a <1 fraction and any value persisted under the old key is now invalid
  const [obj2LoosenFactor, setObj2LoosenFactor] = usePersistentState<number>(
    'solver_obj2_factor_v2',
    0.95
  );
  const [obj3LoosenFactor, setObj3LoosenFactor] = usePersistentState<number>(
    'solver_obj3_factor',
    2
  );

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV: string = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const readinessIssues: ReadinessIssue[] = getReadinessIssues({
    professors, disciplines, classes, preferences, eligibility,
  });
  const dataIncomplete: boolean = hasBlockingIssues(readinessIssues);

  // On an untouched session everything is missing by definition; the list only becomes useful
  // once the user has entered data or actually tried to run
  const [runAttempted, setRunAttempted] = usePersistentState<boolean>(
    'solver_run_attempted',
    false
  );
  const showReadiness: boolean = runAttempted || !isDatasetEmpty({
    professors, disciplines, classes, preferences, eligibility,
  });

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const pendingScrollRef = useRef<boolean>(false);

  // Scrolling a hidden tab does nothing, so defer it until the user comes back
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

  useEffect(() => {
    if (!activeJobId) return;

    let isSubscribed = true;

    const pollJobStatus = async () => {
      try {
        const res = await fetch(`${SOLVER_ENDPOINT}/status/${activeJobId}`);
        if (!res.ok) {
          if (res.status === 404) {
            throw new Error(
              'This solve is no longer tracked by the API — it expired or the backend '
              + 'restarted. Run the solver again.'
            );
          }
          const failure: ApiFailure = await readApiError(res);
          throw new Error(
            failure.kind === 'validation' ? failure.errors.join('; ') : failure.message
          );
        }

        const data: SolveJobStatusResponse = await res.json();
        if (!isSubscribed) return;

        setJobStatus(data.status);

        if (data.status === 'COMPLETED' && data.data) {
          setResult(data.data);
          setActiveJobId(null);
          setLoading(false);
        } else if (data.status === 'FAILED') {
          setError(
            data.error
            || 'The solver stopped without producing a solution and reported no reason.'
          );
          setActiveJobId(null);
          setLoading(false);
        }
      } catch (e: unknown) {
        if (!isSubscribed) return;
        setError(describeException(e));
        setActiveJobId(null);
        setLoading(false);
      }
    };

    pollJobStatus();

    const interval = setInterval(pollJobStatus, 3000);

    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [activeJobId, setActiveJobId, setError, setResult]);

  useEffect(() => {
    if (result && !scrolledToResult) {
      setScrolledToResult(true);
      scrollToBottom();
    }
  }, [result, scrolledToResult, setScrolledToResult]);

  useEffect(() => {
    if (validationErrors && validationErrors.length > 0 && !notifiedVal) {
      toaster.create({
        title: `Input data rejected (${validationErrors.length} problem(s))`,
        description: "The API could not use this data. Each problem is listed below the "
          + "Run button — fix them in the Data Management tabs and run again.",
        type: "error",
        duration: 6000,
        closable: true,
      });
      setNotifiedVal(true);
      scrollToBottom();
    }
  }, [validationErrors, notifiedVal, setNotifiedVal]);

  useEffect(() => {
    if (error && !notifiedErr) {
      toaster.create({
        title: "Solver run failed",
        description: error,
        type: "error",
        duration: 8000,
        closable: true,
      });
      setNotifiedErr(true);
      scrollToBottom();
    }
  }, [error, notifiedErr, setNotifiedErr]);

  const handleRun = async (): Promise<void> => {
    setRunAttempted(true);

    if (dataIncomplete) {
      toaster.create({
        title: "Input data missing",
        description: "The solver needs professors, disciplines, classes and eligibility data "
          + "before it can run. See the details above the Run button.",
        type: "error",
        duration: 6000,
        closable: true,
      });
      return;
    }

    setLoading(true);
    setResult(null);
    setError(null);
    setValidationErrors(null);
    setJobStatus('PENDING');
    
    setScrolledToResult(false);
    setNotifiedVal(false);
    setNotifiedErr(false);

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
        const failure: ApiFailure = await readApiError(res);
        if (failure.kind === 'validation') {
          setValidationErrors(failure.errors);
          setLoading(false);
          return;
        }
        throw new Error(failure.message);
      }

      const data: SolveSubmitResponse = await res.json();
      setActiveJobId(data.job_id);
    } catch (e: unknown) {
      setError(describeException(e));
      setLoading(false);
    }
  };

  return (
    <Box px={6} py={3} maxW="1800px">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={1}>
        Solver Setup
      </Heading>
      <Text fontSize="sm" color="fg.muted" mb={6}>
        Configure search timeout, constraint bounds, and objective relaxation factors.
      </Text>

      <Separator mb={6} />

      <ClassLabel>Execution Scope</ClassLabel>
      <Panel>
        <ParamInput
          label="Solver Max Time"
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
          value={maxTeachingOverload}
          onChange={setMaxTeachingOverload}
          min={0}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max Imbalance (DELTA)"
          value={maxImbalance}
          onChange={setMaxImbalance}
          min={0}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max Discipline Repetition / Year (DR)"
          value={maxDisciplineRepetition}
          onChange={setMaxDisciplineRepetition}
          min={1}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Max PDS Repetition / Semester (PDS)"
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
          value={obj1LoosenFactor}
          onChange={setObj1LoosenFactor}
          min={0}
          max={1}
          step={0.01}
          formatHint={(v: number) => `${((1 - v) * 100).toFixed(1)}% slack`}
        />
        <Separator />
        <ParamInput
          label="Objective 2 (Minimum Satisfaction Factor)"
          value={obj2LoosenFactor}
          onChange={setObj2LoosenFactor}
          min={0}
          max={1}
          step={0.01}
          formatHint={(v: number) => `${((1 - v) * 100).toFixed(1)}% slack`}
        />
        <Separator />
        <ParamInput
          label="Objective 3 (Fragmentation Slack)"
          value={obj3LoosenFactor}
          onChange={setObj3LoosenFactor}
          min={0}
          step={1}
        />
      </Panel>

      {showReadiness && <DataReadinessNotice issues={readinessIssues} action="solve" />}

      <Button
        size="lg"
        width="100%"
        mb={5}
        colorPalette="green"
        onClick={handleRun}
        disabled={loading}
        title={dataIncomplete ? 'Input data is missing — see the list above.' : undefined}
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
          copyText={validationErrors.join('\n')}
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
                <GoToRowButtons
                  message={msg}
                  onGoToLine={onGoToLine}
                  pendingJump={pendingJump}
                />
              </HStack>
            ))}
          </VStack>
        </ErrorBanner>
      )}

      {error && (
        <ErrorBanner title="Solver Execution Failure" copyText={error}>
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
