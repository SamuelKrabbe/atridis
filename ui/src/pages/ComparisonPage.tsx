import {
  useState,
  useMemo,
  useRef,
  type ReactNode,
  type ChangeEvent,
  type JSX,
} from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Icon, Badge, type BoxProps,
} from '@chakra-ui/react';
import {
  GitCompare, Upload, FileSpreadsheet, Trash2, BarChart2, Users, Download, FileJson, Check
} from 'lucide-react';
import { useData } from '@/hooks/useData';
import { useRunOutcome } from '@/hooks/useRunOutcome';
import { useDatasetReadiness } from '@/hooks/useDatasetReadiness';
import { compareSolutions } from '@/api/client';
import { statusLabel } from '@/utils/statusLabels';
import { toCSV } from '@/utils/csv';
import {
  SHEET_FORMATS, downloadText, sheetEntry, timestamp, type SheetFormat,
} from '@/utils/solverResult';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import { toaster } from '@/components/ui/toaster-instance';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { ReportTable, type ResultColumn } from '@/components/results/ReportTable';
import { DistributionChartsPanel } from '@/components/results/DistributionChartsPanel';
import type { ChartSource } from '@/components/results/DistributionCharts';
import { METRIC_COLUMNS } from '@/utils/histograms';
import { HIDDEN_COLUMNS, withPreAndPds } from '@/components/results/columnLayouts';
import { ProblemBanner } from '@/components/ProblemBanner';
import type { PendingJump } from '@/components/ProblemList';
import type { ErrorLocation } from '@/utils/errorLocation';
import type { ComparisonResponse, GlobalComparisonRecord } from '@/types/solver';
import { formatCell, formatFixed } from '@/utils/numberFormat';

// Read down the transposed table, one row each
const GLOBAL_METRICS = [
  "Status",
  "Motivo",
  "Satisfação global (Obj 1)",
  "Equilíbrio da satisfação (Obj 2)",
  "Fragmentação global (Obj 3)",
  "Equilíbrio da fragmentação (Obj 4)",
] as const satisfies readonly (keyof GlobalComparisonRecord)[];

/** Printed under the metric name, as the objective ladder prints it */
const METRIC_SENSE: Partial<Record<keyof GlobalComparisonRecord, string>> = {
  "Satisfação global (Obj 1)": "maximizar",
  "Equilíbrio da satisfação (Obj 2)": "maximizar",
  "Fragmentação global (Obj 3)": "minimizar",
  "Equilíbrio da fragmentação (Obj 4)": "minimizar",
};

type Sense = 'max' | 'min';

// Carga média is left out: neither more nor less load is better for everyone.
const PROFESSOR_METRIC_SENSE: Record<string, Sense> = {
  Peso: 'max',
  Disciplinas: 'min',
  Excedente: 'min',
  Desbalanceamento: 'min',
};

// One hue for fill, outline and text keeps the value readable in both themes.
// A literal yellow: the theme's own is amber and washes out to beige.
const WORST_VALUE_STYLE: BoxProps = {
  bg: { _light: '#fff1b8', _dark: 'rgba(250, 204, 21, 0.14)' },
  borderColor: { _light: '#f2cc4b', _dark: 'rgba(250, 204, 21, 0.4)' },
  color: { _light: '#5c4600', _dark: '#fde68a' },
};

// Values arrive as numbers or as CSV strings; a failed solution's null is not compared.
function numeric(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Best and worst of the values compared, or null when fewer than two can be */
function extremes(values: unknown[], sense: Sense): { best: number; worst: number } | null {
  const numbers = values.map(numeric).filter((v): v is number => v !== null);
  if (numbers.length < 2) return null;
  const highest = Math.max(...numbers);
  const lowest = Math.min(...numbers);
  return sense === 'max' ? { best: highest, worst: lowest } : { best: lowest, worst: highest };
}

// Spares the round trip; /compare enforces the same bound in
// SolutionEvaluator.MAX_COMPARED_SOLUTIONS.
const MAX_SOLUTIONS = 4;

// Prefixed so a file called "Metric.csv" cannot take over the column holding
// the row labels
const SOLUTION_KEY_PREFIX = 'solution:';

// The uploaded Files do not survive a reload, so their results must not either.
if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key: string) => {
      if (key.startsWith('comp_')) sessionStorage.removeItem(key);
    });
  }
}

// The negative margin keeps a marked row as tall as the others, and the
// minimum width makes every mark in a column the same size. IBM Plex Mono's
// digits sit about 0.07em above the middle of its line box, so the uneven
// padding moves them back to the centre without changing the height.
function WorstValue({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Box
      as="span"
      display="inline-block"
      minW="3.5em"
      px={1.5}
      pt="calc(1px + 0.07em)"
      pb="calc(1px - 0.07em)"
      my="-3px"
      borderWidth="1px"
      borderRadius="6px"
      textAlign="center"
      fontWeight="600"
      fontVariantNumeric="tabular-nums"
      title="Pior valor entre as soluções"
      {...WORST_VALUE_STYLE}
    >
      {children}
    </Box>
  );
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

// The API names professor-comparison columns "<Metric> [<solution name>]" (evaluator.py).
// A solution name may itself hold a "[", so the split keys on the metric.
const PROFESSOR_METRICS = [...Object.values(METRIC_COLUMNS).map(c => c.compared), 'Desbalanceamento'];
const PROFESSOR_COLUMN = new RegExp(
  `^(${PROFESSOR_METRICS.map(m => m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')}) \\[(.*)\\]$`,
  's',
);

function splitProfessorColumn(key: string): { metric: string; solution: string | null } {
  const match = PROFESSOR_COLUMN.exec(key);
  if (!match) return { metric: key, solution: null };
  return { metric: match[1], solution: match[2] };
}

interface ComparisonPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
}

/** Benchmarks two to four uploaded solutions side by side */
export function ComparisonPage({ onGoTo, pendingJump }: ComparisonPageProps): JSX.Element {
  const dataset = useData();

  const [loading, setLoading] = useState<boolean>(false);
  const [solutionFiles, setSolutionFiles] = useState<File[]>([]);

  const {
    result, error, problems, anchor, reset, succeed, fail,
  } = useRunOutcome<ComparisonResponse>('comp');
  const readiness = useDatasetReadiness('comp_run_attempted');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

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
          title: "Os nomes das soluções devem ser diferentes",
          description: `${duplicates.join(', ')} tem o mesmo nome de uma solução já na lista. `
            + `A comparação identifica as soluções pelo nome do arquivo, então renomeie uma delas.`,
          type: "warning",
          duration: 7000,
          closable: true,
        });
      }
      if (overCap > 0) {
        toaster.create({
          title: `No máximo ${MAX_SOLUTIONS} soluções`,
          description: `${overCap} arquivo(s) não foram adicionados. Remova um da lista para abrir espaço.`,
          type: "warning",
          duration: 5000,
          closable: true,
        });
      }
      reset();
    }
    // Reset so re-picking a file that was removed still fires a change event
    input.value = '';
  };

  const removeFile = (index: number): void => {
    setSolutionFiles(prev => prev.filter((_, i) => i !== index));
    reset();
  };

  const handleRun = async (): Promise<void> => {
    readiness.markRunAttempted();

    if (solutionFiles.length < 2) {
      fail(new Error(
        `Apenas ${solutionFiles.length} arquivo(s) de solução selecionado(s). `
        + 'A comparação precisa de ao menos 2.'
      ));
      return;
    }

    if (readiness.incomplete) {
      toaster.create({
        title: "Faltam dados de entrada",
        description: "A comparação avalia cada solução contra os dados de entrada (professores, "
          + "disciplinas, turmas, elegibilidade), que ainda não foram carregados. Veja os "
          + "detalhes acima do botão de comparação.",
        type: "error",
        duration: 6000,
        closable: true,
      });
      return;
    }

    setLoading(true);
    reset();

    try {
      succeed(await compareSolutions(dataset, solutionFiles));
    } catch (e: unknown) {
      fail(e);
    } finally {
      setLoading(false);
    }
  };

  // Only global_comparison lists every solution; professors_comparison omits the failures.
  const solutionNames: string[] = useMemo(
    () => result?.global_comparison.map(r => r["Solução"]) ?? [],
    [result]
  );

  // Solutions across the columns, since they are read against each other
  const globalRows: Record<string, unknown>[] = useMemo(() => {
    if (!result) return [];
    return GLOBAL_METRICS.map(metric => {
      const row: Record<string, unknown> = { 'Métrica': metric };
      result.global_comparison.forEach(record => {
        row[`${SOLUTION_KEY_PREFIX}${record["Solução"]}`] = record[metric];
      });
      return row;
    });
  }, [result]);

  // Solutions tied for best are all ticked, but a row where every solution
  // agrees has no better one to point at and gets no tick.
  const bestByMetric: Map<string, number> = useMemo(() => {
    const map = new Map<string, number>();
    globalRows.forEach(row => {
      const metric = String(row['Métrica']);
      const sense = METRIC_SENSE[metric as keyof GlobalComparisonRecord];
      if (!sense) return;
      const values = Object.keys(row)
        .filter(key => key.startsWith(SOLUTION_KEY_PREFIX))
        .map(key => row[key]);
      const found = extremes(values, sense === 'maximizar' ? 'max' : 'min');
      if (found && found.best !== found.worst) map.set(metric, found.best);
    });
    return map;
  }, [globalRows]);

  const globalColumns: ResultColumn[] = useMemo(
    () => [
      { key: 'Métrica', label: 'Métrica' },
      ...solutionNames.map(name => ({
        key: `${SOLUTION_KEY_PREFIX}${name}`,
        label: name,
        verbatim: true,
      })),
    ],
    [solutionNames]
  );

  // A failed solution has a row in global_comparison but no professor columns.
  const statusOf: Map<string, string> = useMemo(() => {
    const map = new Map<string, string>();
    result?.global_comparison.forEach(r => map.set(r["Solução"], r.Status));
    return map;
  }, [result]);

  // All share the one professors_comparison table, differing only in which
  // "<Metric> [<solution>]" column each reads.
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
    // A solution's PRE and PDS terms are shown inside its discipline cell.
    const inCell = new Set([METRIC_COLUMNS.preassigned.compared, METRIC_COLUMNS.pds.compared]);
    const shown = keys.filter(key =>
      !HIDDEN_COLUMNS.has(key) && !inCell.has(splitProfessorColumn(key).metric)
    );
    return shown.map(key => {
      const { metric, solution } = splitProfessorColumn(key);
      return solution === null
        ? { key, label: metric }
        : { key, label: metric, group: solution };
    });
  }, [result]);

  const isWorstProfessorValue = (
    row: Record<string, unknown>, column: ResultColumn
  ): boolean => {
    const { metric, solution } = splitProfessorColumn(column.key);
    const sense = PROFESSOR_METRIC_SENSE[metric];
    if (solution === null || !sense) return false;
    // The discipline cell shows N + PRE + PDS, so that total is what is compared.
    const valueOf = (name: string): unknown => {
      const value = row[`${metric} [${name}]`];
      if (metric !== METRIC_COLUMNS.disciplines.compared || numeric(value) === null) return value;
      return (numeric(value) ?? 0)
        + (numeric(row[`${METRIC_COLUMNS.preassigned.compared} [${name}]`]) ?? 0)
        + (numeric(row[`${METRIC_COLUMNS.pds.compared} [${name}]`]) ?? 0);
    };
    const found = extremes(solutionNames.map(valueOf), sense);
    // When every solution agrees there is no worse one to point at.
    if (!found || found.best === found.worst) return false;
    return numeric(valueOf(solution)) === found.worst;
  };

  const handleProfessorsDownload = (downloadFormat: 'csv' | 'json'): void => {
    if (!result?.professors_comparison.length) return;
    const text = downloadFormat === 'csv'
      ? toCSV(result.professors_comparison)
      : JSON.stringify(result.professors_comparison, null, 2);
    const mime = downloadFormat === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;';
    const filename = `professors_comparison_${timestamp()}.${downloadFormat}`;
    downloadText(text, filename, mime);
  };

  const collectSheets = async (format: SheetFormat) => {
    if (!result) return [];
    const tables = [
      { name: 'global_comparison', rows: result.global_comparison },
      { name: 'professors_comparison', rows: result.professors_comparison },
    ].filter(table => table.rows.length > 0);
    return tables.map(table => sheetEntry(
      format === 'csv' ? toCSV<unknown>(table.rows) : JSON.stringify(table.rows, null, 2),
      table.name,
      format,
    ));
  };

  return (
    <Box px={6} py={3} maxW="1800px">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={4}>
        Comparação de soluções
      </Heading>

      <Separator mb={6} />

      <ClassLabel>Arquivos de solução (ao menos 2)</ClassLabel>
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
              ? "Selecione os arquivos CSV das soluções"
              : `${solutionFiles.length} arquivo(s) selecionado(s)`}
          </Text>
          <Button size="sm" variant="outline" onClick={() => fileInputRef.current?.click()}>
            Adicionar arquivos...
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
                  <Text fontSize="xs" color="fg.muted">{formatFixed(file.size / 1024, 1)} KB</Text>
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

      {readiness.show && <DataReadinessNotice issues={readiness.issues} action="a comparação" />}

      <Button
        size="lg"
        width="100%"
        mb={6}
        colorPalette="purple"
        onClick={handleRun}
        disabled={loading || solutionFiles.length < 2}
        title={
          solutionFiles.length < 2
            ? 'Selecione ao menos 2 arquivos de solução.'
            : readiness.incomplete
              ? 'Faltam dados de entrada — veja a lista acima.'
              : undefined
        }
      >
        {loading ? (
          <><Spinner size="sm" /> Comparando…</>
        ) : (
          <><GitCompare size={16} /> Comparar soluções</>
        )}
      </Button>

      <div ref={anchor} style={{ paddingBottom: '1px' }} />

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
                  <Text fontWeight="600" fontSize="sm">Comparação dos resultados globais</Text>
                  <HStack gap={1} fontSize="xs" color="fg.muted">
                    <Icon as={Check} boxSize={3.5} color="green.600" strokeWidth={3} />
                    <Text>melhor valor de cada objetivo</Text>
                  </HStack>
                </VStack>
              </HStack>
              <HStack gap={2}>
                <Badge colorPalette="green" variant="subtle" size="sm" fontFamily="mono">
                  {result.global_comparison.length} soluções
                </Badge>
                <ExportAllMenu
                  formats={SHEET_FORMATS}
                  archiveName="comparacao"
                  collect={collectSheets}
                />
              </HStack>
            </HStack>

            <Box p={4}>
              <ReportTable
                rows={globalRows}
                columns={globalColumns}
                maxHeight="none"
                cellRender={(row, column) => {
                  if (column.key === 'Métrica') {
                    const sense = METRIC_SENSE[row['Métrica'] as keyof GlobalComparisonRecord];
                    if (!sense) return undefined;
                    return (
                      <VStack align="start" gap={0}>
                        <Text>{String(row['Métrica'])}</Text>
                        <Text fontSize="2xs" color="fg.muted">{sense}</Text>
                      </VStack>
                    );
                  }
                  const value = row[column.key];
                  if (value === null || value === undefined) return '—';
                  // The one prose cell: a nowrap cell would push it off-screen.
                  if (row['Métrica'] === 'Motivo') {
                    return <Text whiteSpace="normal" minW="320px" maxW="560px">{String(value)}</Text>;
                  }
                  const best = bestByMetric.get(String(row['Métrica']));
                  if (best !== undefined) {
                    if (numeric(value) !== best) return undefined;
                    return (
                      <HStack gap={1.5}>
                        <Text>{formatCell(value)}</Text>
                        <Icon
                          as={Check}
                          boxSize={4}
                          color="green.600"
                          strokeWidth={3}
                          aria-label="Melhor valor"
                        />
                      </HStack>
                    );
                  }
                  if (row['Métrica'] !== 'Status') return undefined;
                  const failed = String(value).includes('FAILED');
                  return (
                    <Badge
                      colorPalette={failed ? 'red' : 'green'}
                      variant="subtle"
                      size="sm"
                      fontFamily="mono"
                      textTransform="uppercase"
                    >
                      {statusLabel(String(value))}
                    </Badge>
                  );
                }}
              />
            </Box>
          </Box>

          <DistributionChartsPanel sources={chartSources}
            excludedCategories={result.excluded_categories ?? null}
            storageKey="comp_charts" />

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
                      <Text fontWeight="600" fontSize="sm">Comparação dos resultados por professor</Text>
                      {/* Inline and middle-aligned, so the swatch centres on the
                          lowercase letters rather than on the line box. */}
                      <Text fontSize="xs" color="fg.muted">
                        <Box
                          as="span" display="inline-block" verticalAlign="middle"
                          w="10px" h="10px" mr={1.5} borderWidth="1px" borderRadius="3px"
                          {...WORST_VALUE_STYLE}
                        />
                        pior valor de cada professor entre as soluções
                      </Text>
                    </VStack>
                  </HStack>
                  <HStack gap={2}>
                    <Badge colorPalette="blue" variant="subtle" size="sm" fontFamily="mono">
                      {result.professors_comparison.length} professores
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
                  <ReportTable
                    rows={result.professors_comparison}
                    columns={professorColumns}
                    cellRender={(row, column) => {
                      const { metric, solution } = splitProfessorColumn(column.key);
                      const disciplines = metric === METRIC_COLUMNS.disciplines.compared
                        ? withPreAndPds(
                          row, column.key,
                          `${METRIC_COLUMNS.preassigned.compared} [${solution}]`,
                          `${METRIC_COLUMNS.pds.compared} [${solution}]`,
                        )
                        : undefined;
                      return isWorstProfessorValue(row, column) ? (
                        <WorstValue>{disciplines ?? formatCell(row[column.key])}</WorstValue>
                      ) : disciplines;
                    }}
                    maxHeight="550px"
                  />
                </Box>
              </Box>
            </>
          )}

        </VStack>
      )}

      <ProblemBanner
        title={`${problems?.length ?? 0} problema(s) nos arquivos enviados`}
        error={error}
        problems={problems}
        onGoTo={onGoTo}
        pendingJump={pendingJump}
      />
    </Box>
  );
}
