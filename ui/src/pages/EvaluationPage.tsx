import { useState, useEffect, useRef, type ReactNode, type ChangeEvent } from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Icon,
} from '@chakra-ui/react';
import { Upload, FileSpreadsheet, Trash2, CheckCircle2 } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { toaster } from '@/components/ui/toaster-instance';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { describeException, readApiError, type ApiFailure } from '@/utils/apiError';
import { ProblemBanner } from '@/components/ProblemBanner';
import type { PendingJump } from '@/components/ProblemList';
import type { ErrorLocation } from '@/utils/errorLocation';
import {
  getReadinessIssues,
  hasBlockingIssues,
  isDatasetEmpty,
  type ReadinessIssue,
} from '@/utils/dataReadiness';
import type { ApiProblem, EvaluationResponse } from '@/types/solver';
import { EvaluationResultPanel } from '@/components/results/EvaluationResultPanel';
import type { Class, Discipline, Preference, Professor } from '@/types';

// A reload drops the uploaded File, so results kept across it could not be traced back to
// the input that produced them
if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key) => {
      if (key.startsWith('eval_')) sessionStorage.removeItem(key);
    });
  }
}

function ClassLabel({ children }: { children: ReactNode }) {
  return (
    <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wide" color="fg.muted" mb={2}>
      {children}
    </Text>
  );
}

interface EvaluationPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
}

export function EvaluationPage({ onGoTo, pendingJump }: EvaluationPageProps) {
  const EVAL_ENDPOINT = "/api/evaluate";
  const {
    professors, disciplines, classes, preferences, eligibility,
    maxTeachingOverload, maxImbalance, maxDisciplineRepetition, maxPdsRepetition,
  } = useData();

  const [loading, setLoading] = useState(false);
  const [solutionFile, setSolutionFile] = useState<File | null>(null);

  const [result, setResult] = usePersistentState<EvaluationResponse | null>('eval_result', null);
  const [error, setError] = usePersistentState<string | null>('eval_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<ApiProblem[] | null>('eval_val_errors', null);
  const [showLogs, setShowLogs] = usePersistentState<boolean>('eval_show_logs', false);

  const [scrolledToResult, setScrolledToResult] = usePersistentState<boolean>('eval_scrolled_res', false);
  const [notifiedFail, setNotifiedFail] = usePersistentState<boolean>(
    'eval_notified_fail', false
  );

  const profKeys = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const readinessIssues: ReadinessIssue[] = getReadinessIssues({
    professors, disciplines, classes, preferences, eligibility,
  });
  const dataIncomplete: boolean = hasBlockingIssues(readinessIssues);

  // On an untouched session everything is missing by definition; the list only becomes useful
  // once the user has entered data or actually tried to run
  const [runAttempted, setRunAttempted] = usePersistentState<boolean>('eval_run_attempted', false);
  const showReadiness: boolean = runAttempted || !isDatasetEmpty({
    professors, disciplines, classes, preferences, eligibility,
  });

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scrollToBottom = () => {
    setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  useEffect(() => {
    if (result && !scrolledToResult) {
      setScrolledToResult(true);
      scrollToBottom();
    }
  }, [result, scrolledToResult, setScrolledToResult]);

  // No toast: the banner below reports the same failure, and a toast in the corner covers
  // the jump buttons on the last rows of it for as long as it is up
  useEffect(() => {
    if ((error || validationErrors?.length) && !notifiedFail) {
      setNotifiedFail(true);
      scrollToBottom();
    }
  }, [error, validationErrors, notifiedFail, setNotifiedFail]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSolutionFile(e.target.files[0]);
      setResult(null);
      setError(null);
      setValidationErrors(null);
    }
  };

  const handleRun = async () => {
    setRunAttempted(true);

    if (!solutionFile) {
      setError("No solution file selected. Choose the assignment CSV you want to evaluate.");
      return;
    }

    if (dataIncomplete) {
      toaster.create({
        title: "Input data missing",
        description: "Evaluation compares the solution against the base data (professors, "
          + "disciplines, classes, eligibility), which is not loaded yet. See the details "
          + "above the Evaluate button.",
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
    setScrolledToResult(false);
    setNotifiedFail(false);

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
        const failure: ApiFailure = await readApiError(res);
        if (failure.kind === 'validation') {
          setValidationErrors(failure.problems);
          return;
        }
        throw new Error(failure.message);
      }

      const data: EvaluationResponse = await res.json();
      setResult(data);
    } catch (e: unknown) {
      setError(describeException(e));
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

      {showReadiness && <DataReadinessNotice issues={readinessIssues} action="evaluation" />}

      <Button
        size="lg"
        width="100%"
        mb={5}
        colorPalette="blue"
        onClick={handleRun}
        disabled={loading || !solutionFile}
        title={
          !solutionFile
            ? 'Select a solution CSV first.'
            : dataIncomplete
              ? 'Input data is missing — see the list above.'
              : undefined
        }
      >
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

      <ProblemBanner
        title={`Found ${validationErrors?.length ?? 0} constraint violation(s) or error(s)`}
        error={error}
        problems={validationErrors}
        onGoTo={onGoTo}
        pendingJump={pendingJump}
      />
    </Box>
  );
}
