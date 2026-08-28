import {
  useState,
  useEffect,
  useRef,
  type ReactNode,
  type JSX,
} from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Separator, NumberInput, Icon,
} from '@chakra-ui/react';
import { Play } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { ResultPanel } from '@/components/results/ResultPanel';
import { SolveProgressBar } from '@/components/SolveProgress';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { toaster } from '@/components/ui/toaster-instance';
import {
  asProblems, describeException, failureText, readApiError, type ApiFailure
} from '@/utils/apiError';
import { ProblemBanner } from '@/components/ProblemBanner';
import type { PendingJump } from '@/components/ProblemList';
import type { ErrorLocation } from '@/utils/errorLocation';
import {
  getReadinessIssues,
  hasBlockingIssues,
  isDatasetEmpty,
  type ReadinessIssue,
} from '@/utils/dataReadiness';
import type {
  ApiProblem,
  SolverResponse,
  SolveProgress,
  SolveSubmitResponse,
  SolveJobStatusResponse
} from '@/types/solver';
import type { Class, Discipline, Preference, Professor } from '@/types';

// A reload means "start over": drop any job still running on the server. A tab switch
// remounts this page too, and must not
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

function ClassLabel({ children, mb = 2 }: { children: ReactNode; mb?: number }): JSX.Element {
  return (
    <Text
      fontSize="xs"
      fontFamily="mono"
      textTransform="uppercase"
      letterSpacing="wide"
      color="fg.muted"
      mb={mb}
    >
      {children}
    </Text>
  );
}

/** Smooth unless the reader asked the system for less motion. */
function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
}

function Panel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Box bg="bg.subtle" border="1px solid" borderColor="border" borderRadius="md" px={4} mb={6}>
      {children}
    </Box>
  );
}

const FIELD_WIDTH = '140px';

type NumberFieldProps = {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  formatHint?: (value: number) => string;
};

function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  formatHint,
}: NumberFieldProps): JSX.Element {
  return (
    <VStack align="end" gap={1} width={FIELD_WIDTH}>
      <NumberInput.Root
        value={String(value)}
        onValueChange={(e) => onChange(e.valueAsNumber)}
        min={min}
        max={max}
        step={step}
        width="100%"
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
  );
}

type ParamInputProps = NumberFieldProps & {
  label: string;
  hint?: string;
};

function ParamInput({ label, hint, ...field }: ParamInputProps): JSX.Element {
  return (
    <HStack justify="space-between" align="center" py={3}>
      <VStack align="start" gap={0}>
        <Text fontSize="sm" fontWeight="500">{label}</Text>
        {hint && <Text fontSize="xs" color="fg.muted">{hint}</Text>}
      </VStack>
      <NumberField {...field} />
    </HStack>
  );
}

function ColumnLabel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Text
      fontSize="xs"
      fontFamily="mono"
      textTransform="uppercase"
      letterSpacing="wide"
      color="fg.muted"
      textAlign="right"
      width={FIELD_WIDTH}
    >
      {children}
    </Text>
  );
}

type StageRowProps = {
  label: string;
  /** Direction the stage optimizes in, worded as the results tables word it. */
  sense: 'maximize' | 'minimize';
  time: number;
  onTimeChange: (value: number) => void;
  /** Null for the last stage: nothing runs after it, so nothing is relaxed. */
  relaxation: NumberFieldProps | null;
};

function StageRow({ label, sense, time, onTimeChange, relaxation }: StageRowProps): JSX.Element {
  return (
    <HStack justify="space-between" align="center" py={3} gap={4}>
      <VStack align="start" gap={0}>
        <Text fontSize="sm" fontWeight="500">{label}</Text>
        <Text fontSize="xs" fontFamily="mono" color="fg.muted">{sense}</Text>
      </VStack>
      <HStack gap={4} align="start">
        {relaxation
          ? <NumberField {...relaxation} />
          : (
            // 40px is a number input's height, so the dash keeps their line
            <HStack width={FIELD_WIDTH} height="40px" justify="flex-end">
              <Text fontSize="sm" color="fg.subtle">—</Text>
            </HStack>
          )}
        <NumberField value={time} onChange={onTimeChange} min={1} step={1} />
      </HStack>
    </HStack>
  );
}

interface SolverSetupPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
}

export function SolverSetupPage({
  onGoTo,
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
  const [progress, setProgress] = useState<SolveProgress | null>(null);

  // The objective a command was issued against, so a skip stops reading as
  // pending the moment the solver has moved on. An abort holds until the job
  // ends, since nothing after it changes
  const [issued, setIssued] = useState<{ command: 'skip' | 'abort'; stageKey: string } | null>(
    null
  );
  const pendingCommand: 'skip' | 'abort' | null =
    issued && (issued.command === 'abort' || issued.stageKey === progress?.stage_key)
      ? issued.command
      : null;

  // A job id left in storage means a solve is still running: come back up loading, not idle
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem('solver_job_id');
      return !!stored && stored !== 'null';
    }
    return false;
  });

  const [result, setResult] = usePersistentState<SolverResponse | null>('solver_result', null);
  const [error, setError] = usePersistentState<string | null>('solver_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<ApiProblem[] | null>(
    'solver_val_errors',
    null
  );
  const [showLogs, setShowLogs] = usePersistentState<boolean>('solver_show_logs', false);

  // Remounting on every tab switch would otherwise re-scroll and re-toast
  const [scrolledToResult, setScrolledToResult] = usePersistentState<boolean>(
    'solver_scrolled_res',
    false
  );
  const [notifiedFail, setNotifiedFail] = usePersistentState<boolean>(
    'solver_notified_fail', false
  );

  // A stage that ends early hands its leftover on, so these are budgets, not caps
  const [obj1MaxTime, setObj1MaxTime] = usePersistentState<number>('solver_obj1_time', 28);
  const [obj2MaxTime, setObj2MaxTime] = usePersistentState<number>('solver_obj2_time', 7);
  const [obj3MaxTime, setObj3MaxTime] = usePersistentState<number>('solver_obj3_time', 28);
  const [obj4MaxTime, setObj4MaxTime] = usePersistentState<number>('solver_obj4_time', 7);

  const [obj1Relaxation, setObj1Relaxation] = usePersistentState<number>(
    'solver_obj1_relaxation',
    1.0
  );
  const [obj2Relaxation, setObj2Relaxation] = usePersistentState<number>(
    'solver_obj2_relaxation',
    1.0
  );
  const [obj3Relaxation, setObj3Relaxation] = usePersistentState<number>(
    'solver_obj3_relaxation',
    0
  );

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV: string = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const readinessIssues: ReadinessIssue[] = getReadinessIssues({
    professors, disciplines, classes, preferences, eligibility,
  });
  const dataIncomplete: boolean = hasBlockingIssues(readinessIssues);

  // Hidden on an untouched session, where everything is missing by definition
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
      bottomRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }, 80);
  };

  useEffect(() => {
    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'visible' && pendingScrollRef.current) {
        pendingScrollRef.current = false;
        setTimeout(() => {
          bottomRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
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
          throw new Error(failureText(failure));
        }

        const data: SolveJobStatusResponse = await res.json();
        if (!isSubscribed) return;

        setProgress(data.progress ?? null);

        if (data.status === 'COMPLETED' && data.data) {
          setResult(data.data);
          setActiveJobId(null);
          setProgress(null);
          setIssued(null);
          setLoading(false);
        } else if (data.status === 'FAILED') {
          // The infeasibility core names the clashing bounds, each on a professor's row
          setValidationErrors(
            data.problems && data.problems.length > 0 ? asProblems(data.problems) : null
          );
          setError(
            data.error
            || 'The solver stopped without producing a solution and reported no reason.'
          );
          setActiveJobId(null);
          setProgress(null);
          setIssued(null);
          setLoading(false);
        }
      } catch (e: unknown) {
        if (!isSubscribed) return;
        setError(describeException(e));
        setActiveJobId(null);
        setProgress(null);
        setIssued(null);
        setLoading(false);
      }
    };

    pollJobStatus();

    // One second, not three: the bar interpolates between polls, but an
    // objective boundary landing mid-interval must not sit stale on screen
    const interval = setInterval(pollJobStatus, 1000);

    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [activeJobId, setActiveJobId, setError, setResult, setValidationErrors]);

  // The bar sits at the foot of a form taller than the viewport, so a run would
  // start off screen. Two traps: a sticky element counts as in view and never
  // scrolls itself, hence the anchor below it; and a queued bar is one line that
  // grows by its own height, so the scroll waits for the first progress
  const barIsLive: boolean = loading && progress !== null;
  useEffect(() => {
    if (!barIsLive) return;
    const id = setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    }, 80);
    return () => clearTimeout(id);
  }, [barIsLive]);

  useEffect(() => {
    if (result && !scrolledToResult) {
      setScrolledToResult(true);
      scrollToBottom();
    }
  }, [result, scrolledToResult, setScrolledToResult]);

  useEffect(() => {
    if ((error || validationErrors?.length) && !notifiedFail) {
      setNotifiedFail(true);
      scrollToBottom();
    }
  }, [error, validationErrors, notifiedFail, setNotifiedFail]);

  const sendCommand = async (command: 'skip' | 'abort'): Promise<void> => {
    if (!activeJobId) return;
    setIssued({ command, stageKey: progress?.stage_key ?? '' });
    try {
      const res: Response = await fetch(`${SOLVER_ENDPOINT}/${activeJobId}/${command}`, {
        method: 'POST',
      });
      // 409 means the run finished on its own between the click and the request
      if (!res.ok && res.status !== 409) {
        const failure: ApiFailure = await readApiError(res);
        throw new Error(failureText(failure));
      }
    } catch (e: unknown) {
      toaster.create({
        title: command === 'skip' ? 'Could not skip' : 'Could not abort',
        description: describeException(e),
        type: 'error',
        duration: 5000,
        closable: true,
      });
      setIssued(null);
    }
  };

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
    setProgress(null);

    setScrolledToResult(false);
    setNotifiedFail(false);

    try {
      const formData: FormData = new FormData();
      const toBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });

      formData.append('professors', toBlob(toCSV<Professor>(professors)), 'professors.csv');
      formData.append('disciplines', toBlob(toCSV<Discipline>(disciplines)), 'disciplines.csv');
      formData.append('classes', toBlob(toCSV<Class>(classes)), 'classes.csv');
      formData.append('preferences', toBlob(toCSV<Preference>(preferences)), 'preferences.csv');
      formData.append('eligibility', toBlob(eligibilityCSV), 'eligibility.csv');

      const params: URLSearchParams = new URLSearchParams({
        max_time_obj1: String(obj1MaxTime),
        max_time_obj2: String(obj2MaxTime),
        max_time_obj3: String(obj3MaxTime),
        max_time_obj4: String(obj4MaxTime),
        default_max_TO: String(maxTeachingOverload),
        default_max_DELTA: String(maxImbalance),
        default_max_DR: String(maxDisciplineRepetition),
        default_max_PDS: String(maxPdsRepetition),
        relax_obj1: String(obj1Relaxation),
        relax_obj2: String(obj2Relaxation),
        relax_obj3: String(obj3Relaxation),
      });

      const res: Response = await fetch(`${SOLVER_ENDPOINT}?${params.toString()}`, { 
        method: "POST", 
        body: formData 
      });

      if (!res.ok) {
        const failure: ApiFailure = await readApiError(res);
        if (failure.kind === 'validation') {
          setValidationErrors(failure.problems);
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
        Configure constraint bounds, and the relaxation factor and time limit of each
        objective stage.
      </Text>

      <Separator mb={6} />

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

      {/* The captions ride the section label, which is empty anyway, rather
          than costing the panel a header row of its own */}
      <HStack justify="space-between" align="baseline" mb={2}>
        <ClassLabel mb={0}>Objective Stages</ClassLabel>
        <HStack gap={4} pr={4}>
          <ColumnLabel>Relaxation Factor</ColumnLabel>
          <ColumnLabel>Time Limit [s]</ColumnLabel>
        </HStack>
      </HStack>
      <Panel>
        <StageRow
          label="Objective 1 (Global Satisfaction)"
          sense="maximize"
          time={obj1MaxTime}
          onTimeChange={setObj1MaxTime}
          relaxation={{
            value: obj1Relaxation,
            onChange: setObj1Relaxation,
            min: 0,
            max: 1,
            step: 0.01,
            formatHint: (v: number) => `${((1 - v) * 100).toFixed(1)}% slack`,
          }}
        />
        <Separator />
        <StageRow
          label="Objective 2 (Satisfaction Balance)"
          sense="maximize"
          time={obj2MaxTime}
          onTimeChange={setObj2MaxTime}
          relaxation={{
            value: obj2Relaxation,
            onChange: setObj2Relaxation,
            min: 0,
            max: 1,
            step: 0.01,
            formatHint: (v: number) => `${((1 - v) * 100).toFixed(1)}% slack`,
          }}
        />
        <Separator />
        <StageRow
          label="Objective 3 (Global Fragmentation)"
          sense="minimize"
          time={obj3MaxTime}
          onTimeChange={setObj3MaxTime}
          relaxation={{
            value: obj3Relaxation,
            onChange: setObj3Relaxation,
            min: 0,
            step: 1,
          }}
        />
        <Separator />
        <StageRow
          label="Objective 4 (Fragmentation Balance)"
          sense="minimize"
          time={obj4MaxTime}
          onTimeChange={setObj4MaxTime}
          relaxation={null}
        />
      </Panel>

      {showReadiness && <DataReadinessNotice issues={readinessIssues} action="solve" />}

      {loading ? (
        <SolveProgressBar
          progress={progress}
          onSkip={() => void sendCommand('skip')}
          onAbort={() => void sendCommand('abort')}
          pendingCommand={pendingCommand}
        />
      ) : (
        <Button
          size="lg"
          width="100%"
          mb={5}
          colorPalette="green"
          className="solve-run-button"
          onClick={handleRun}
          title={dataIncomplete ? 'Input data is missing — see the list above.' : undefined}
        >
          <Icon as={Play} boxSize={4} /> Run Solver
        </Button>
      )}

      <div ref={bottomRef} style={{ paddingBottom: '1px' }} />

      {result && (
        <ResultPanel
          result={result}
          showLogs={showLogs}
          onToggleLogs={() => setShowLogs(prev => !prev)}
        />
      )}

      <ProblemBanner
        title={`Found ${validationErrors?.length ?? 0} validation rule conflict(s)`}
        error={error}
        problems={validationErrors}
        onGoTo={onGoTo}
        pendingJump={pendingJump}
      />
    </Box>
  );
}
