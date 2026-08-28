import {
  useState,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type ChangeEvent,
  type JSX,
} from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Icon, Badge,
} from '@chakra-ui/react';
import {
  GitCompare, Upload, FileSpreadsheet, Trash2, BarChart2, Users, Download, FileJson
} from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { downloadText, timestamp } from '@/utils/solverResult';
import { toaster } from '@/components/ui/toaster-instance';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { DataTable, type ResultColumn } from '@/components/results/DataTable';
import { DistributionChartsPanel } from '@/components/results/DistributionChartsPanel';
import type { ChartSource } from '@/components/results/DistributionCharts';
import { METRIC_COLUMNS } from '@/utils/histograms';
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
import type { Class, Discipline, Preference, Professor } from '@/types';
import type { ApiProblem } from '@/types/solver';

type GlobalComparisonRecord = {
  "Solution Name": string;
  "Status": string;
  "Global Satisfaction (Obj 1)": number | null;
  "Satisfaction Balance (Obj 2)": number | null;
  "Global Fragmentation (Obj 3)": number | null;
  "Fragmentation Balance (Obj 4)": number | null;
};

// Read down the transposed table, one row each
const GLOBAL_METRICS = [
  "Status",
  "Global Satisfaction (Obj 1)",
  "Satisfaction Balance (Obj 2)",
  "Global Fragmentation (Obj 3)",
  "Fragmentation Balance (Obj 4)",
] as const satisfies readonly (keyof GlobalComparisonRecord)[];

/** Printed under the metric name, as the objective ladder prints it. */
const METRIC_SENSE: Partial<Record<keyof GlobalComparisonRecord, string>> = {
  "Global Satisfaction (Obj 1)": "maximize",
  "Satisfaction Balance (Obj 2)": "maximize",
  "Global Fragmentation (Obj 3)": "minimize",
  "Fragmentation Balance (Obj 4)": "minimize",
};

// Spares the round trip; /compare enforces the same bound in
// SolutionEvaluator.MAX_COMPARED_SOLUTIONS
const MAX_SOLUTIONS = 4;

// Prefixed so a file called "Metric.csv" cannot take over the column holding
// the row labels
const SOLUTION_KEY_PREFIX = 'solution:';

type RowPrimitiveValue = string | number | boolean | null;

type ComparisonResponse = {
  status: string;
  log: string[];
  global_comparison: GlobalComparisonRecord[];
  professors_comparison: Record<string, RowPrimitiveValue>[];
};

// The uploaded Files do not survive a reload, so their results must not either
if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key: string) => {
      if (key.startsWith('comp_')) sessionStorage.removeItem(key);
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

// /compare keys solutions by the filename minus its last extension (app.py),
// so two files sharing one collapse there. Deduplicated by the same name here.
function solutionLabel(file: File): string {
  return file.name.replace(/\.[^./\\]*$/, '');
}

// The API names professor-comparison columns "<Metric> [<solution name>]" (evaluator.py)
function splitProfessorColumn(key: string): { metric: string; solution: string | null } {
  const openIdx = key.lastIndexOf('[');
  if (openIdx === -1 || !key.endsWith(']')) return { metric: key, solution: null };
  return {
    metric: key.slice(0, openIdx).trim(),
    solution: key.slice(openIdx + 1, -1),
  };
}

interface ComparisonPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
}

export function ComparisonPage({ onGoTo, pendingJump }: ComparisonPageProps): JSX.Element {
  const COMP_ENDPOINT = "/api/compare";
  const {
    professors, disciplines, classes, preferences, eligibility,
    maxTeachingOverload, maxImbalance, maxDisciplineRepetition, maxPdsRepetition,
  } = useData();

  const [loading, setLoading] = useState<boolean>(false);
  const [solutionFiles, setSolutionFiles] = useState<File[]>([]);

  const [result, setResult] = usePersistentState<ComparisonResponse | null>('comp_result', null);
  const [error, setError] = usePersistentState<string | null>('comp_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<ApiProblem[] | null>(
    'comp_val_errors',
    null
  );
  
  const [scrolledToResult, setScrolledToResult] = usePersistentState<boolean>('comp_scrolled_res', false);
  const [notifiedFail, setNotifiedFail] = usePersistentState<boolean>(
    'comp_notified_fail', false
  );

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV: string = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const readinessIssues: ReadinessIssue[] = getReadinessIssues({
    professors, disciplines, classes, preferences, eligibility,
  });
  const dataIncomplete: boolean = hasBlockingIssues(readinessIssues);

  // Hidden on an untouched session, where everything is missing by definition
  const [runAttempted, setRunAttempted] = usePersistentState<boolean>('comp_run_attempted', false);
  const showReadiness: boolean = runAttempted || !isDatasetEmpty({
    professors, disciplines, classes, preferences, eligibility,
  });

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scrollToBottom = (): void => {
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

  useEffect(() => {
    if ((error || validationErrors?.length) && !notifiedFail) {
      setNotifiedFail(true);
      scrollToBottom();
    }
  }, [error, validationErrors, notifiedFail, setNotifiedFail]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const input = e.target;
    if (input.files && input.files.length > 0) {
      const picked: File[] = Array.from(input.files);
      const seen = new Set(solutionFiles.map(solutionLabel));
      const fresh: File[] = [];
      const duplicates: string[] = [];

      for (const file of picked) {
        const label = solutionLabel(file);
        if (seen.has(label)) {
          duplicates.push(file.name);
          continue;
        }
        seen.add(label);
        fresh.push(file);
      }

      const accepted = fresh.slice(0, MAX_SOLUTIONS - solutionFiles.length);
      const overCap = fresh.length - accepted.length;

      setSolutionFiles(prev => [...prev, ...accepted]);
      if (duplicates.length > 0) {
        toaster.create({
          title: "Solution names must differ",
          description: `${duplicates.join(', ')} shares a name with a solution already in the `
            + `list. The comparison identifies solutions by filename, so rename one of them.`,
          type: "warning",
          duration: 7000,
          closable: true,
        });
      }
      if (overCap > 0) {
        toaster.create({
          title: `At most ${MAX_SOLUTIONS} solutions`,
          description: `${overCap} file(s) were not added. Remove one from the list to make room.`,
          type: "warning",
          duration: 5000,
          closable: true,
        });
      }
      setResult(null);
      setError(null);
    }
    // Reset so re-picking a file that was removed still fires a change event
    input.value = '';
  };

  const removeFile = (index: number): void => {
    setSolutionFiles(prev => prev.filter((_, i) => i !== index));
    setResult(null);
  };

  const handleRun = async (): Promise<void> => {
    setRunAttempted(true);

    if (solutionFiles.length < 2) {
      setError(
        `Only ${solutionFiles.length} solution file(s) selected. A comparison needs at least 2.`
      );
      return;
    }

    if (dataIncomplete) {
      toaster.create({
        title: "Input data missing",
        description: "Comparison scores each solution against the base data (professors, "
          + "disciplines, classes, eligibility), which is not loaded yet. See the details "
          + "above the Run Comparison button.",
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
      const formData: FormData = new FormData();
      const toBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });

      formData.append('professors', toBlob(toCSV<Professor>(professors)), 'professors.csv');
      formData.append('disciplines', toBlob(toCSV<Discipline>(disciplines)), 'disciplines.csv');
      formData.append('classes', toBlob(toCSV<Class>(classes)), 'classes.csv');
      formData.append('preferences', toBlob(toCSV<Preference>(preferences)), 'preferences.csv');
      formData.append('eligibility', toBlob(eligibilityCSV), 'eligibility.csv');

      solutionFiles.forEach((file: File) => {
        formData.append('solutions', file);
      });

      const params: URLSearchParams = new URLSearchParams({
        default_max_TO: String(maxTeachingOverload),
        default_max_DELTA: String(maxImbalance),
        default_max_DR: String(maxDisciplineRepetition),
        default_max_PDS: String(maxPdsRepetition),
      });

      const res: Response = await fetch(`${COMP_ENDPOINT}?${params.toString()}`, {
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

      const data: ComparisonResponse = await res.json();
      setResult(data);
    } catch (e: unknown) {
      setError(describeException(e));
    } finally {
      setLoading(false);
    }
  };

  // Only global_comparison lists every solution; professors_comparison omits the failures
  const solutionNames: string[] = useMemo(
    () => result?.global_comparison.map(r => r["Solution Name"]) ?? [],
    [result]
  );

  // Solutions across the columns, since they are read against each other
  const globalRows: Record<string, unknown>[] = useMemo(() => {
    if (!result) return [];
    return GLOBAL_METRICS.map(metric => {
      const row: Record<string, unknown> = { Metric: metric };
      result.global_comparison.forEach(record => {
        row[`${SOLUTION_KEY_PREFIX}${record["Solution Name"]}`] = record[metric];
      });
      return row;
    });
  }, [result]);

  const globalColumns: ResultColumn[] = useMemo(
    () => [
      { key: 'Metric', label: 'Metric' },
      ...solutionNames.map(name => ({
        key: `${SOLUTION_KEY_PREFIX}${name}`,
        label: name,
        verbatim: true,
      })),
    ],
    [solutionNames]
  );

  // A failed solution has a row in global_comparison but no professor columns
  const statusOf: Map<string, string> = useMemo(() => {
    const map = new Map<string, string>();
    result?.global_comparison.forEach(r => map.set(r["Solution Name"], r.Status));
    return map;
  }, [result]);

  // All share the one professors_comparison table, differing only in which
  // "<Metric> [<solution>]" column each reads
  const chartSources: ChartSource[] = useMemo(() => {
    const rows = result?.professors_comparison ?? [];
    if (!rows.length) return [];
    return solutionNames
      .filter(name => !(statusOf.get(name) ?? '').includes('FAILED'))
      .map(name => ({
        name,
        rows,
        columnFor: (metricId: string) => `${METRIC_COLUMNS[metricId].compared} [${name}]`,
      }));
  }, [result, solutionNames, statusOf]);

  const professorColumns: ResultColumn[] = useMemo(() => {
    const keys = result?.professors_comparison[0]
      ? Object.keys(result.professors_comparison[0])
      : [];
    return keys.map(key => {
      const { metric, solution } = splitProfessorColumn(key);
      return solution === null
        ? { key, label: metric }
        : { key, label: metric, group: solution };
    });
  }, [result]);

  const handleProfessorsDownload = (downloadFormat: 'csv' | 'json'): void => {
    if (!result?.professors_comparison.length) return;
    const text = downloadFormat === 'csv'
      ? toCSV(result.professors_comparison)
      : JSON.stringify(result.professors_comparison, null, 2);
    const mime = downloadFormat === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;';
    const filename = `professors_comparison_${timestamp()}.${downloadFormat}`;
    downloadText(text, filename, mime);
  };

  return (
    <Box px={6} py={3} maxW="1800px">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={1}>
        Solution Comparison
      </Heading>
      <Text fontSize="sm" color="fg.muted" mb={6}>
        Upload 2 or more historical or generated solutions to compare objectives side-by-side.
      </Text>

      <Separator mb={6} />

      <ClassLabel>Solution Files (At least 2 required)</ClassLabel>
      <Box
        bg="bg.subtle"
        border="1px dashed"
        borderColor="border.emphasized"
        borderRadius="md"
        p={6}
        mb={6}
      >
        <input
          type="file"
          accept=".csv"
          multiple
          ref={fileInputRef}
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        
        <VStack gap={3} mb={solutionFiles.length > 0 ? 4 : 0}>
          {solutionFiles.length === 0 && <Icon as={Upload} boxSize={8} color="fg.muted" />}
          <Text fontSize="sm" fontWeight="500">
            {solutionFiles.length === 0
              ? "Select Solution CSVs"
              : `${solutionFiles.length} files selected`}
          </Text>
          <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
            Add Files...
          </Button>
        </VStack>

        {solutionFiles.length > 0 && (
          <VStack align="stretch" gap={2} mt={4} pt={4} borderTop="1px solid" borderColor="border">
            {solutionFiles.map((file: File, idx: number) => (
              <HStack
                key={`${file.name}-${idx}`}
                justify="space-between"
                bg="bg.panel"
                p={2.5}
                borderRadius="md"
                border="1px solid"
                borderColor="border"
              >
                <HStack gap={3}>
                  <Icon as={FileSpreadsheet} boxSize={5} color="blue.500" />
                  <Text fontSize="sm" fontWeight="500">{file.name}</Text>
                  <Text fontSize="xs" color="fg.muted">{(file.size / 1024).toFixed(1)} KB</Text>
                </HStack>
                <Button
                  size="sm"
                  variant="ghost"
                  colorPalette="red"
                  onClick={() => removeFile(idx)}
                >
                  <Trash2 size={15} />
                </Button>
              </HStack>
            ))}
          </VStack>
        )}
      </Box>

      {showReadiness && <DataReadinessNotice issues={readinessIssues} action="comparison" />}

      <Button
        size="lg"
        width="100%"
        mb={6}
        colorPalette="purple"
        onClick={handleRun}
        disabled={loading || solutionFiles.length < 2}
        title={
          solutionFiles.length < 2
            ? 'Select at least 2 solution CSVs first.'
            : dataIncomplete
              ? 'Input data is missing — see the list above.'
              : undefined
        }
      >
        {loading ? (
          <><Spinner size="sm" /> Comparing…</>
        ) : (
          <><GitCompare size={16} /> Run Comparison</>
        )}
      </Button>

      <div ref={bottomRef} style={{ paddingBottom: '1px' }} />

      {result && (
        <VStack align="stretch" gap={8} mb={12}>

          <Box
            bg="bg.panel"
            border="1px solid"
            borderColor="border"
            borderTop="4px solid"
            borderTopColor="green.500"
            borderRadius="lg"
            boxShadow="sm"
            overflow="hidden"
          >
            <HStack
              justify="space-between"
              bg="bg.subtle"
              px={5}
              py={3.5}
              borderBottom="1px solid"
              borderColor="border"
            >
              <HStack gap={2.5}>
                <Icon as={BarChart2} boxSize={5} color="green.500" />
                <VStack align="start" gap={0}>
                  <Text fontWeight="600" fontSize="sm">Global Results Comparison</Text>
                </VStack>
              </HStack>
              <Badge colorPalette="green" variant="subtle" size="sm" fontFamily="mono">
                {result.global_comparison.length} Solutions
              </Badge>
            </HStack>

            <Box p={4}>
              <DataTable
                rows={globalRows}
                columns={globalColumns}
                maxHeight="none"
                cellRender={(row, column) => {
                  if (column.key === 'Metric') {
                    const sense = METRIC_SENSE[row.Metric as keyof GlobalComparisonRecord];
                    if (!sense) return undefined;
                    return (
                      <VStack align="start" gap={0}>
                        <Text>{String(row.Metric)}</Text>
                        <Text fontSize="2xs" color="fg.muted">{sense}</Text>
                      </VStack>
                    );
                  }
                  const value = row[column.key];
                  if (value === null || value === undefined) return '—';
                  if (row.Metric !== 'Status') return undefined;
                  const failed = String(value).includes('FAILED');
                  return (
                    <Badge
                      colorPalette={failed ? 'red' : 'green'}
                      variant="subtle"
                      size="sm"
                      fontFamily="mono"
                    >
                      {String(value)}
                    </Badge>
                  );
                }}
              />
            </Box>
          </Box>

          <DistributionChartsPanel sources={chartSources} storageKey="comp_charts" />

          {result.professors_comparison && result.professors_comparison.length > 0 && (
            <>
              <Box
                bg="bg.panel"
                border="1px solid"
                borderColor="border"
                borderTop="4px solid"
                borderTopColor="blue.500"
                borderRadius="lg"
                boxShadow="sm"
                overflow="hidden"
              >
                <HStack
                  justify="space-between"
                  bg="bg.subtle"
                  px={5}
                  py={3.5}
                  borderBottom="1px solid"
                  borderColor="border"
                >
                  <HStack gap={2.5}>
                    <Icon as={Users} boxSize={5} color="blue.500" />
                    <VStack align="start" gap={0}>
                      <Text fontWeight="600" fontSize="sm">Professor Results Comparison</Text>
                    </VStack>
                  </HStack>
                  <HStack gap={2}>
                    <Badge colorPalette="blue" variant="subtle" size="sm" fontFamily="mono">
                      {result.professors_comparison.length} Professors
                    </Badge>
                    <Button
                      size="xs"
                      variant="outline"
                      colorPalette="gray"
                      onClick={() => handleProfessorsDownload('csv')}
                    >
                      <Icon as={Download} boxSize={3} /> CSV
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      colorPalette="gray"
                      onClick={() => handleProfessorsDownload('json')}
                    >
                      <Icon as={FileJson} boxSize={3} /> JSON
                    </Button>
                  </HStack>
                </HStack>

                <Box p={4}>
                  <DataTable
                    rows={result.professors_comparison}
                    columns={professorColumns}
                    maxHeight="550px"
                  />
                </Box>
              </Box>
            </>
          )}

        </VStack>
      )}

      <ProblemBanner
        title={`Found ${validationErrors?.length ?? 0} issue(s) in uploaded files`}
        error={error}
        problems={validationErrors}
        onGoTo={onGoTo}
        pendingJump={pendingJump}
      />
    </Box>
  );
}
