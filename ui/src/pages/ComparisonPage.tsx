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
  Spinner, Separator, Icon, Table, Badge,
} from '@chakra-ui/react';
import {
  GitCompare, XCircle, Upload, FileSpreadsheet, Trash2, BarChart2, Users, Download, FileJson
} from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { downloadText, timestamp } from '@/utils/solverResult';
import { toaster } from '@/components/ui/toaster-instance';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { describeException, readApiError, type ApiFailure } from '@/utils/apiError';
import {
  getReadinessIssues,
  hasBlockingIssues,
  isDatasetEmpty,
  type ReadinessIssue,
} from '@/utils/dataReadiness';
import type { Class, Discipline, Preference, Professor } from '@/types';

type GlobalComparisonRecord = {
  "Solution Name": string;
  "Status": string;
  "Global Satisfaction (Obj 1)": number | null;
  "Satisfaction Balance (Obj 2)": number | null;
  "Global Fragmentation (Obj 3)": number | null;
  "Fragmentation Balance (Obj 4)": number | null;
  "Evaluation Time [s]": number | null;
};

type RowPrimitiveValue = string | number | boolean | null;

type ComparisonResponse = {
  status: string;
  log: string[];
  global_comparison: GlobalComparisonRecord[];
  professors_comparison: Record<string, RowPrimitiveValue>[];
};

// A reload drops the uploaded Files, so results kept across it could not be traced back to
// the inputs that produced them.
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

// The picker re-delivers files still highlighted from an earlier pick, so identity is by
// name and size rather than by object.
function fileIdentity(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

// Uploaded filenames are too long for table headers; the legend maps each alias back.
function aliasForIndex(idx: number): string {
  return `S${idx + 1}`;
}

// The API names professor-comparison columns "<Metric> [<solution name>]" (see evaluator.py).
// Splitting them lets the solution be named once per group instead of on every column.
function splitProfessorColumn(key: string): { metric: string; solution: string | null } {
  const openIdx = key.lastIndexOf('[');
  if (openIdx === -1 || !key.endsWith(']')) return { metric: key, solution: null };
  return {
    metric: key.slice(0, openIdx).trim(),
    solution: key.slice(openIdx + 1, -1),
  };
}

type ProfessorColumnGroup = {
  solution: string;
  alias: string;
  columns: { key: string; metric: string }[];
};

function Legend({
  solutionNames,
  aliasOf,
  statusOf,
}: {
  solutionNames: string[];
  aliasOf: Map<string, string>;
  statusOf: Map<string, string>;
}): JSX.Element {
  return (
    <HStack gap={2} wrap="wrap" mb={-2}>
      {solutionNames.map((name) => {
        const failed = statusOf.get(name)?.includes('FAILED') ?? false;
        return (
          <HStack key={name} gap={1.5} bg="bg.subtle" border="1px solid" borderColor="border" borderRadius="full" pl={1} pr={3} py={1}>
            <Badge colorPalette={failed ? 'red' : 'green'} variant="solid" size="sm" fontFamily="mono" borderRadius="full">
              {aliasOf.get(name)}
            </Badge>
            <Text fontSize="xs" color="fg.muted" fontFamily="mono" title={name}>
              {name}
            </Text>
          </HStack>
        );
      })}
    </HStack>
  );
}

function ErrorBanner({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <Box my={4} border="1px solid" borderColor="red.300" borderRadius="md" overflow="hidden" role="alert">
      <HStack px={3} py={2} bg="red.subtle" borderBottom="1px solid" borderColor="red.200">
        <XCircle size={15} className="text-red-500 shrink-0" />
        <Text fontSize="xs" fontWeight="600" color="red.600" letterSpacing="tight">
          {title}
        </Text>
      </HStack>
      <Box p={3} bg="bg.panel">{children}</Box>
    </Box>
  );
}

export function ComparisonPage(): JSX.Element {
  const COMP_ENDPOINT = "/api/compare";
  const {
    professors, disciplines, classes, preferences, eligibility,
    maxTeachingOverload, maxImbalance, maxDisciplineRepetition, maxPdsRepetition,
  } = useData();

  const [loading, setLoading] = useState<boolean>(false);
  const [solutionFiles, setSolutionFiles] = useState<File[]>([]);

  const [result, setResult] = usePersistentState<ComparisonResponse | null>('comp_result', null);
  const [error, setError] = usePersistentState<string | null>('comp_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<string[] | null>(
    'comp_val_errors',
    null
  );
  
  const [scrolledToResult, setScrolledToResult] = usePersistentState<boolean>('comp_scrolled_res', false);
  const [notifiedVal, setNotifiedVal] = usePersistentState<boolean>('comp_notified_val', false);
  const [notifiedErr, setNotifiedErr] = usePersistentState<boolean>('comp_notified_err', false);

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV: string = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const readinessIssues: ReadinessIssue[] = getReadinessIssues({
    professors, disciplines, classes, preferences, eligibility,
  });
  const dataIncomplete: boolean = hasBlockingIssues(readinessIssues);

  // On an untouched session everything is missing by definition; the list only becomes useful
  // once the user has entered data or actually tried to run.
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
    if (validationErrors && validationErrors.length > 0 && !notifiedVal) {
      toaster.create({
        title: `Comparison rejected (${validationErrors.length} problem(s))`,
        description: "The uploaded solutions or the base data failed validation. Each problem "
          + "is listed below.",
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
        title: "Comparison failed",
        description: error,
        type: "error",
        duration: 8000,
        closable: true,
      });
      setNotifiedErr(true);
      scrollToBottom();
    }
  }, [error, notifiedErr, setNotifiedErr]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    const input = e.target;
    if (input.files && input.files.length > 0) {
      const picked: File[] = Array.from(input.files);
      setSolutionFiles(prev => {
        const seen = new Set(prev.map(fileIdentity));
        return [...prev, ...picked.filter(f => !seen.has(fileIdentity(f)))];
      });
      setResult(null);
      setError(null);
    }
    // Reset so re-picking a file that was removed still fires a change event.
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
    setNotifiedErr(false);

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
          setValidationErrors(failure.errors);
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

  // Aliases follow global_comparison: it is the only table listing every solution, since
  // professors_comparison omits the ones that failed.
  const solutionNames: string[] = useMemo(
    () => result?.global_comparison.map(r => r["Solution Name"]) ?? [],
    [result]
  );
  const aliasOf: Map<string, string> = useMemo(() => {
    const map = new Map<string, string>();
    solutionNames.forEach((name, idx) => map.set(name, aliasForIndex(idx)));
    return map;
  }, [solutionNames]);
  const statusOf: Map<string, string> = useMemo(() => {
    const map = new Map<string, string>();
    result?.global_comparison.forEach(r => map.set(r["Solution Name"], r.Status));
    return map;
  }, [result]);

  const professorColumns: string[] = useMemo(
    () => (result?.professors_comparison[0] ? Object.keys(result.professors_comparison[0]) : []),
    [result]
  );
  const professorGroups: ProfessorColumnGroup[] = useMemo(() => {
    const groups: ProfessorColumnGroup[] = [];
    const bySolution = new Map<string, ProfessorColumnGroup>();
    for (const key of professorColumns) {
      const { metric, solution } = splitProfessorColumn(key);
      if (solution === null) continue;
      let group = bySolution.get(solution);
      if (!group) {
        group = { solution, alias: aliasOf.get(solution) ?? solution, columns: [] };
        bySolution.set(solution, group);
        groups.push(group);
      }
      group.columns.push({ key, metric });
    }
    return groups;
  }, [professorColumns, aliasOf]);
  const groupIndexOfColumn: Map<string, number> = useMemo(() => {
    const map = new Map<string, number>();
    professorGroups.forEach((group, gIdx) => {
      group.columns.forEach(col => map.set(col.key, gIdx));
    });
    return map;
  }, [professorGroups]);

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

          <Legend solutionNames={solutionNames} aliasOf={aliasOf} statusOf={statusOf} />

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

            <Box overflowX="auto">
              <Table.Root size="sm" interactive>
                <Table.Header>
                  <Table.Row bg="bg.subtle">
                    <Table.ColumnHeader px={5}>Solution</Table.ColumnHeader>
                    <Table.ColumnHeader>Status</Table.ColumnHeader>
                    <Table.ColumnHeader textAlign="right">
                      Global Satisfaction (Obj 1)
                    </Table.ColumnHeader>
                    <Table.ColumnHeader textAlign="right">
                      Satisfaction Balance (Obj 2)
                    </Table.ColumnHeader>
                    <Table.ColumnHeader textAlign="right">
                      Global Fragmentation (Obj 3)
                    </Table.ColumnHeader>
                    <Table.ColumnHeader textAlign="right" px={5}>
                      Fragmentation Balance (Obj 4)
                    </Table.ColumnHeader>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {result.global_comparison.map((row: GlobalComparisonRecord, idx: number) => (
                    <Table.Row key={idx}>
                      <Table.Cell px={5} fontWeight="bold" fontFamily="mono">
                        {aliasOf.get(row["Solution Name"]) ?? row["Solution Name"]}
                      </Table.Cell>
                      <Table.Cell
                        color={row.Status?.includes("FAILED") ? "red.500" : "green.500"}
                        fontWeight="600"
                      >
                        {row.Status}
                      </Table.Cell>
                      <Table.Cell textAlign="right" fontFamily="mono">
                        {row["Global Satisfaction (Obj 1)"] ?? "—"}
                      </Table.Cell>
                      <Table.Cell textAlign="right" fontFamily="mono">
                        {row["Satisfaction Balance (Obj 2)"] ?? "—"}
                      </Table.Cell>
                      <Table.Cell textAlign="right" fontFamily="mono">
                        {row["Global Fragmentation (Obj 3)"] ?? "—"}
                      </Table.Cell>
                      <Table.Cell textAlign="right" px={5} fontFamily="mono">
                        {row["Fragmentation Balance (Obj 4)"] ?? "—"}
                      </Table.Cell>
                    </Table.Row>
                  ))}
                </Table.Body>
              </Table.Root>
            </Box>
          </Box>

          {result.professors_comparison && result.professors_comparison.length > 0 && (
            <>
              <HStack gap={3} my={1}>
                <Separator flex="1" />
                <Text
                  fontSize="xs"
                  fontFamily="mono"
                  color="fg.muted"
                  textTransform="uppercase"
                  letterSpacing="wider"
                >
                  Granular Drill-Down
                </Text>
                <Separator flex="1" />
              </HStack>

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

                <Box overflowX="auto" maxH="550px">
                  <Table.Root size="sm" minW="max-content" striped>
                    <Table.Header>
                      <Table.Row bg="bg.subtle">
                        <Table.ColumnHeader
                          px={5}
                          position="sticky"
                          top={0}
                          zIndex={3}
                          bg="bg.subtle"
                        />
                        {professorGroups.map((group, gIdx) => (
                          <Table.ColumnHeader
                            key={group.solution}
                            colSpan={group.columns.length}
                            textAlign="center"
                            fontFamily="mono"
                            fontWeight="700"
                            color="blue.600"
                            borderLeft={gIdx > 0 ? "2px solid" : undefined}
                            borderLeftColor="border.emphasized"
                            position="sticky"
                            top={0}
                            zIndex={3}
                            bg="bg.subtle"
                            title={group.solution}
                          >
                            {group.alias}
                          </Table.ColumnHeader>
                        ))}
                      </Table.Row>
                      <Table.Row bg="bg.subtle">
                        {professorColumns.map((key: string, idx: number, arr: string[]) => {
                          const { metric } = splitProfessorColumn(key);
                          const gIdx = groupIndexOfColumn.get(key);
                          const isFirstOfGroup = gIdx !== undefined
                            && professorGroups[gIdx].columns[0].key === key;
                          return (
                            <Table.ColumnHeader
                              key={key}
                              textAlign={key === "Professor" ? "left" : "right"}
                              px={idx === 0 || idx === arr.length - 1 ? 5 : 3}
                              borderLeft={gIdx !== undefined && gIdx > 0 && isFirstOfGroup ? "2px solid" : undefined}
                              borderLeftColor="border.emphasized"
                              position="sticky"
                              top="33px"
                              zIndex={2}
                              bg="bg.subtle"
                            >
                              {metric}
                            </Table.ColumnHeader>
                          );
                        })}
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {result.professors_comparison.map((row: Record<string, RowPrimitiveValue>, idx: number) => (
                        <Table.Row key={idx}>
                          {Object.entries(row).map(([key, val], cIdx, arr) => {
                            const gIdx = groupIndexOfColumn.get(key);
                            const isFirstOfGroup = gIdx !== undefined
                              && professorGroups[gIdx].columns[0].key === key;
                            return (
                              <Table.Cell
                                key={cIdx}
                                textAlign={key === "Professor" ? "left" : "right"}
                                fontFamily={key === "Professor" ? "mono" : "inherit"}
                                fontWeight={key === "Professor" ? "600" : "normal"}
                                px={cIdx === 0 || cIdx === arr.length - 1 ? 5 : 3}
                                borderLeft={gIdx !== undefined && gIdx > 0 && isFirstOfGroup ? "2px solid" : undefined}
                                borderLeftColor="border.emphasized"
                              >
                                {val !== null && val !== undefined ? String(val) : "—"}
                              </Table.Cell>
                            );
                          })}
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Root>
                </Box>
              </Box>
            </>
          )}

        </VStack>
      )}

      {validationErrors && validationErrors.length > 0 && (
        <ErrorBanner title={`Found ${validationErrors.length} issue(s) in uploaded files`}>
          <VStack align="stretch" gap={1.5}>
            {validationErrors.map((msg: string, i: number) => (
              <HStack key={i} align="start" gap={2}>
                <Text fontSize="xs" color="red.500" fontWeight="bold">•</Text>
                <Text fontSize="xs" color="fg.error" flex="1" fontFamily="mono">{msg}</Text>
              </HStack>
            ))}
          </VStack>
        </ErrorBanner>
      )}

      {error && (
        <ErrorBanner title="Comparison System Error">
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
