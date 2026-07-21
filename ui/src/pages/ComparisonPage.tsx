import {
  useState,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
  type ChangeEvent,
  type JSX,
} from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, NumberInput, Icon, Table, Badge,
} from '@chakra-ui/react';
import {
  GitCompare, XCircle, Upload, FileSpreadsheet, Trash2, BarChart2, Users
} from 'lucide-react';
import { useData } from '@/hooks/useData';
import { toCSV } from '@/utils/csv';
import { buildEligibilityCSV } from '@/utils/eligibility';
import { toaster } from '@/components/ui/toaster';
import type { FastApiErrorResponse } from '@/types/solver';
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

if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key: string) => {
      if (key.startsWith('comp_')) sessionStorage.removeItem(key);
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

// Uploaded filenames can be long; tables show short "S1"/"S2" aliases (in upload order)
// and the legend below maps each alias back to its filename.
function aliasForIndex(idx: number): string {
  return `S${idx + 1}`;
}

// Professor-comparison columns are named "<Metric> [<solution name>]" by the API
// (see evaluator.py); split that back into its parts so headers can show just the metric
// and the alias can be shown once per group instead of once per column.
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

type ParamInputProps = {
  label: string;
  hint?: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
};

function ParamInput({ label, hint, value, onChange, min, max }: ParamInputProps): JSX.Element {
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

export function ComparisonPage(): JSX.Element {
  const COMP_ENDPOINT = "/api/compare";
  const { professors, disciplines, classes, preferences, eligibility } = useData();
  
  const [loading, setLoading] = useState<boolean>(false);
  const [solutionFiles, setSolutionFiles] = useState<File[]>([]);

  const [result, setResult] = usePersistentState<ComparisonResponse | null>('comp_result', null);
  const [error, setError] = usePersistentState<string | null>('comp_error', null);
  const [validationErrors, setValidationErrors] = usePersistentState<string[] | null>(
    'comp_val_errors',
    null
  );
  
  const [notifiedResult, setNotifiedResult] = usePersistentState<boolean>('comp_notified_res', false);
  const [notifiedVal, setNotifiedVal] = usePersistentState<boolean>('comp_notified_val', false);
  const [notifiedErr, setNotifiedErr] = usePersistentState<boolean>('comp_notified_err', false);

  const [maxTeachingOverload, setMaxTeachingOverload] = usePersistentState<number>('comp_max_to', 4);
  const [maxImbalance, setMaxImbalance] = usePersistentState<number>('comp_max_delta', 4);
  const [maxDisciplineRepetition, setMaxDisciplineRepetition] = usePersistentState<number>(
    'comp_max_dr',
    2
  );
  const [maxPdsRepetition, setMaxPdsRepetition] = usePersistentState<number>('comp_max_pds', 2);

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);
  const eligibilityCSV: string = buildEligibilityCSV(eligibility, profKeys, discKeys);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const scrollToBottom = (): void => {
    setTimeout(() => {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  useEffect(() => {
    if (result && !notifiedResult) {
      const count: number = result.global_comparison.length;
      toaster.create({
        title: "Comparison Completed",
        description: `The comparison engine successfully compared ${count} solutions.`,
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

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>): void => {
    if (e.target.files) {
      const newFiles: File[] = Array.from(e.target.files);
      setSolutionFiles(prev => [...prev, ...newFiles]);
      setResult(null);
      setError(null);
    }
  };

  const removeFile = (index: number): void => {
    setSolutionFiles(prev => prev.filter((_, i) => i !== index));
    setResult(null);
  };

  const handleRun = async (): Promise<void> => {
    if (solutionFiles.length < 2) {
      setError("Please select at least 2 solution CSV files to perform a comparison.");
      return;
    }

    setLoading(true);
    setResult(null);
    setError(null);
    setValidationErrors(null);
    setNotifiedResult(false);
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
        if (typeof detail === "string") throw new Error(detail);
        throw new Error(`An unexpected error occurred (HTTP ${res.status})`);
      }

      const data: ComparisonResponse = await res.json();
      setResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // Alias derivation: order of appearance in global_comparison is the canonical solution
  // order (it includes FAILED solutions, which professors_comparison omits).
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

      <ClassLabel>Constraint Defaults</ClassLabel>
      <Panel>
        <ParamInput
          label="Max Teaching Overload (TO)"
          hint="Default: 4h"
          value={maxTeachingOverload}
          onChange={setMaxTeachingOverload}
          min={0}
        />
        <Separator />
        <ParamInput
          label="Max Imbalance (DELTA)"
          hint="Default: 4h"
          value={maxImbalance}
          onChange={setMaxImbalance}
          min={0}
        />
        <Separator />
        <ParamInput
          label="Max Discipline Repetition / Year (DR)"
          hint="Default: 2"
          value={maxDisciplineRepetition}
          onChange={setMaxDisciplineRepetition}
          min={1}
        />
        <Separator />
        <ParamInput
          label="Max PDS Repetition / Semester (PDS)"
          hint="Default: 2"
          value={maxPdsRepetition}
          onChange={setMaxPdsRepetition}
          min={1}
        />
      </Panel>

      <Button
        size="lg"
        width="100%"
        mb={6}
        colorPalette="purple"
        onClick={handleRun}
        disabled={loading || solutionFiles.length < 2}
      >
        {loading ? (
          <><Spinner size="sm" /> Comparing…</>
        ) : (
          <><GitCompare size={16} /> Run Comparison</>
        )}
      </Button>

      <div ref={bottomRef} style={{ paddingBottom: '1px' }} />

      {/* Upgraded UI/UX Section for Dashboard Tables */}
      {result && (
        <VStack align="stretch" gap={8} mb={12}>

          <Legend solutionNames={solutionNames} aliasOf={aliasOf} statusOf={statusOf} />

          {/* Table Card 1: Global Objectives (Purple Accent) */}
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
                  <Text fontWeight="600" fontSize="sm">Global Objectives Comparison</Text>
                  <Text fontSize="xs" color="fg.muted">
                    High-level satisfaction and fragmentation KPIs
                  </Text>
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

          {/* Visual Breakwater between sections */}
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

              {/* Table Card 2: Professor Load Matrix (Blue Accent) */}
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
                      <Text fontWeight="600" fontSize="sm">Professor Distributions Comparison</Text>
                      <Text fontSize="xs" color="fg.muted">
                        Individual teaching allocations and teaching load distribution
                      </Text>
                    </VStack>
                  </HStack>
                  <Badge colorPalette="blue" variant="subtle" size="sm" fontFamily="mono">
                    {result.professors_comparison.length} Professors
                  </Badge>
                </HStack>

                <Box overflowX="auto" maxH="550px">
                  <Table.Root size="sm" minW="max-content">
                    <Table.Header>
                      {/* Row 1: one spanning header per solution, tinted/divided to mark group boundaries */}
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
                            bg={gIdx % 2 === 1 ? "bg.muted" : "bg.subtle"}
                            title={group.solution}
                          >
                            {group.alias}
                          </Table.ColumnHeader>
                        ))}
                      </Table.Row>
                      {/* Row 2: metric name only — the alias above already identifies the solution */}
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
                              bg={gIdx !== undefined && gIdx % 2 === 1 ? "bg.muted" : "bg.subtle"}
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
                                bg={gIdx !== undefined && gIdx % 2 === 1 ? "bg.subtle" : undefined}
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
