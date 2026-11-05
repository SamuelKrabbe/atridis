import {
  useState,
  useMemo,
  useRef,
  type ReactNode,
  type ChangeEvent,
  type JSX,
} from 'react';
import {
  Box, Flex, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Icon, Badge, type BoxProps,
} from '@chakra-ui/react';
import {
  GitCompare, Upload, FileSpreadsheet, Trash2, BarChart2, Users, Download, FileJson, Check
} from 'lucide-react';
import { useData } from '@/hooks/useData';
import { useRunOutcome } from '@/hooks/useRunOutcome';
import { useDatasetReadiness } from '@/hooks/useDatasetReadiness';
import { compareSolutions } from '@/api/client';
import { toCSV } from '@/utils/csv';
import { downloadText, sheetEntry, timestamp } from '@/utils/solverResult';
import { collectCharts, type ChartsExporter } from '@/utils/chartExport';
import { isChartFormat, resultExportGroups, type ExportFormat } from '@/utils/exportAll';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import { StatusBadge } from '@/components/results/StatusBadge';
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

// Linhas da tabela transposta, de cima para baixo
const GLOBAL_METRICS = [
  "Status",
  "Motivo",
  "Satisfação global (Obj 1)",
  "Equilíbrio da satisfação (Obj 2)",
  "Fragmentação global (Obj 3)",
  "Equilíbrio da fragmentação (Obj 4)",
] as const satisfies readonly (keyof GlobalComparisonRecord)[];

/** Exibido sob o nome da métrica, como na escada de objetivos */
const METRIC_SENSE: Partial<Record<keyof GlobalComparisonRecord, string>> = {
  "Satisfação global (Obj 1)": "maximizar",
  "Equilíbrio da satisfação (Obj 2)": "maximizar",
  "Fragmentação global (Obj 3)": "minimizar",
  "Equilíbrio da fragmentação (Obj 4)": "minimizar",
};

type Sense = 'max' | 'min';

// Sem carga média: nem mais nem menos carga é melhor para todos.
const PROFESSOR_METRIC_SENSE: Record<string, Sense> = {
  Peso: 'max',
  Disciplinas: 'min',
  Excedente: 'min',
  Desbalanceamento: 'min',
};

// Amarelo fixo: o do tema é âmbar e desbota para bege.
const WORST_VALUE_STYLE: BoxProps = {
  bg: { _light: '#fff1b8', _dark: 'rgba(250, 204, 21, 0.14)' },
  borderColor: { _light: '#f2cc4b', _dark: 'rgba(250, 204, 21, 0.4)' },
  color: { _light: '#5c4600', _dark: '#fde68a' },
};

// Chega número ou string de CSV; o null de uma solução que falhou fica de fora.
function numeric(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Melhor e pior valor, ou null com menos de dois valores numéricos */
function extremes(values: unknown[], sense: Sense): { best: number; worst: number } | null {
  const numbers = values.map(numeric).filter((v): v is number => v !== null);
  if (numbers.length < 2) return null;
  const highest = Math.max(...numbers);
  const lowest = Math.min(...numbers);
  return sense === 'max' ? { best: highest, worst: lowest } : { best: lowest, worst: highest };
}

// O mesmo limite de SolutionEvaluator.MAX_COMPARED_SOLUTIONS, que /compare impõe.
const MAX_SOLUTIONS = 4;

// O prefixo impede que um arquivo "Métrica.csv" tome a coluna dos rótulos de linha
const SOLUTION_KEY_PREFIX = 'solution:';

// Os File enviados não sobrevivem a um recarregamento, então seus resultados também não.
if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key: string) => {
      if (key.startsWith('comp_')) sessionStorage.removeItem(key);
    });
  }
}

// Os dígitos da IBM Plex Mono ficam ~0,07em acima do centro da linha; o padding desigual
// os recentraliza sem mudar a altura.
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
      color="fg.label" fontWeight="label"
      mb={2}
    >
      {children}
    </Text>
  );
}

// O nome pelo qual /compare indexa as soluções (app.py): dois arquivos com o mesmo nome
// colidiriam lá, então a página deduplica por ele.
function solutionLabel(file: File): string {
  return file.name.replace(/\.[^./\\]*$/, '');
}

// A API nomeia as colunas da comparação de professores "<Metric> [<solution name>]" (evaluator.py).
// O nome de uma solução pode conter "[", então a divisão se guia pela métrica.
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

/** Compara de duas a quatro soluções enviadas, lado a lado */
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
    // Zerado para que escolher de novo um arquivo removido dispare `change`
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

  // Só global_comparison lista todas as soluções; professors_comparison omite as que falharam.
  const solutionNames: string[] = useMemo(
    () => result?.global_comparison.map(r => r["Solução"]) ?? [],
    [result]
  );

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

  // Todo empate no melhor valor é marcado; uma linha em que todas concordam fica sem marca.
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

  // Uma solução que falhou tem linha em global_comparison, mas nenhuma coluna de professor.
  const statusOf: Map<string, string> = useMemo(() => {
    const map = new Map<string, string>();
    result?.global_comparison.forEach(r => map.set(r["Solução"], r.Status));
    return map;
  }, [result]);

  // Todas leem professors_comparison, cada uma pela sua coluna "<Metric> [<solution>]".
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
    // Os termos PRE e PDS de uma solução aparecem dentro da sua célula de disciplinas.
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
    // A célula de disciplinas mostra N + PRE + PDS, então esse total é o comparado.
    const valueOf = (name: string): unknown => {
      const value = row[`${metric} [${name}]`];
      if (metric !== METRIC_COLUMNS.disciplines.compared || numeric(value) === null) return value;
      return (numeric(value) ?? 0)
        + (numeric(row[`${METRIC_COLUMNS.preassigned.compared} [${name}]`]) ?? 0)
        + (numeric(row[`${METRIC_COLUMNS.pds.compared} [${name}]`]) ?? 0);
    };
    const found = extremes(solutionNames.map(valueOf), sense);
    // Quando todas as soluções concordam, não há pior a apontar.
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

  const charts = useRef<ChartsExporter | null>(null);

  const collect = async (format: ExportFormat) => {
    if (isChartFormat(format)) return collectCharts(charts, format);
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
                  <Icon as={FileSpreadsheet} boxSize={5} color="brand.500" />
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

      <Flex justify="flex-end" mb={6}>
        <Button
          colorPalette="brand"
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
      </Flex>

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
                  groups={resultExportGroups(chartSources.length
                    ? undefined
                    : 'Nenhuma solução comparada traz resultados por professor.')}
                  archiveName="comparacao"
                  collect={collect}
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
                  // Única célula de prosa: sem quebra de linha, sairia da tela.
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
                    <StatusBadge
                      status={String(value)}
                      colorPalette={failed ? 'red' : 'green'}
                      variant="subtle"
                      size="sm"
                    />
                  );
                }}
              />
            </Box>
          </Box>

          <DistributionChartsPanel sources={chartSources}
            excludedCategories={result.excluded_categories ?? null}
            storageKey="comp_charts" exportRef={charts} />

          {result.professors_comparison && result.professors_comparison.length > 0 && (
            <>
              <Box
                bg="bg.panel"
                border="1px solid"
                borderColor="border"
                borderTop="4px solid"
                borderTopColor="brand.500"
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
                    <Icon as={Users} boxSize={5} color="brand.500" />
                    <VStack align="start" gap={0}>
                      <Text fontWeight="600" fontSize="sm">Comparação dos resultados por professor</Text>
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
                    <Badge colorPalette="brand" variant="subtle" size="sm" fontFamily="mono">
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
