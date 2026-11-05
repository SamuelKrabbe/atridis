import {
  Fragment,
  useState,
  useEffect,
  useMemo,
  type ReactNode,
  type JSX,
} from 'react';
import {
  Box, Flex, VStack, HStack, Heading, Text, Button,
  Separator, Icon, Checkbox, Select, Portal, createListCollection,
} from '@chakra-ui/react';
import { Play, RotateCcw, Settings } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useStableCallback } from '@/hooks/useStableCallback';
import { useRunOutcome } from '@/hooks/useRunOutcome';
import { useDatasetReadiness } from '@/hooks/useDatasetReadiness';
import {
  commandSolve, payloadFingerprint, serializeDataset, submitSolve, type DatasetPayload, type StageParams,
} from '@/api/client';
import { useSolveJobPolling } from '@/hooks/useSolveJobPolling';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { SolutionEditor } from '@/components/edit/SolutionEditor';
import { discardDraft, draftSummary, type DraftSummary } from '@/utils/edit/draft';
import {
  recallSnapshot, rememberSnapshot, type RunMeta, type SolveSnapshot,
} from '@/utils/edit/snapshot';
import { countLabel } from '@/utils/edit/format';
import { ResultPanel } from '@/components/results/ResultPanel';
import { SolveProgressBar } from '@/components/SolveProgress';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { toaster } from '@/components/ui/toaster-instance';
import { FIELD_WIDTH, NumberField, type NumberFieldProps } from '@/components/NumberField';
import { describeException } from '@/utils/apiError';
import { failedJob, pendingCommand, type IssuedCommand, type SolveCommand } from '@/utils/solveJob';
import {
  categoryLabel, categoryOptions, defaultExcludedCategories, sameCodeSet,
} from '@/utils/professorCategories';
import type { SettingsTab } from '@/components/SettingsDialog';
import { ProblemBanner } from '@/components/ProblemBanner';
import type { PendingJump } from '@/components/ProblemList';
import type { ErrorLocation } from '@/utils/errorLocation';
import type {
  SolverResponse,
  SolveProgress,
  SolveJobStatusResponse
} from '@/types/solver';
import { formatFixed } from '@/utils/numberFormat';
import { DEFAULTS } from '@/utils/defaults';
import {
  STAGES, formatDuration, isStageTimes, sameStageTimes, totalTime, withStageTime,
} from '@/utils/stages';

function ClassLabel({ children, mb = 2 }: { children: ReactNode; mb?: number }): JSX.Element {
  return (
    <Text
      fontSize="xs"
      fontFamily="mono"
      textTransform="uppercase"
      letterSpacing="wide"
      color="fg.label" fontWeight="label"
      mb={mb}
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
      color="fg.label" fontWeight="label"
      textAlign="right"
      width={FIELD_WIDTH}
    >
      {children}
    </Text>
  );
}

type CategorySelectProps = {
  /** Category codes to offer, in menu order */
  options: string[];
  /** Codes currently excluded */
  value: string[];
  onChange: (value: string[]) => void;
};

function CategorySelect({ options, value, onChange }: CategorySelectProps): JSX.Element {
  const { categories: definitions } = useData();
  const collection = useMemo(
    () => createListCollection({
      items: options.map(code => ({ value: code, label: categoryLabel(definitions, code) })),
    }),
    [options, definitions]
  );

  return (
    <Select.Root
      multiple
      collection={collection}
      value={value}
      onValueChange={(details) => onChange(details.value)}
      width="320px"
    >
      <Select.HiddenSelect />
      <Select.Control>
        <Select.Trigger>
          <Select.ValueText placeholder="Nenhuma: todos os professores contam" />
        </Select.Trigger>
        <Select.IndicatorGroup>
          <Select.Indicator />
        </Select.IndicatorGroup>
      </Select.Control>
      <Portal>
        <Select.Positioner>
          <Select.Content>
            {collection.items.map(item => (
              <Select.Item item={item} key={item.value}>
                {item.label}
                <Select.ItemIndicator />
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Positioner>
      </Portal>
    </Select.Root>
  );
}

type StageRowProps = {
  label: string;
  /** Direction the stage optimizes in, worded as the results tables word it */
  sense: 'maximizar' | 'minimizar';
  time: number;
  onTimeChange: (value: number) => void;
  /** Greys out the time field: the run ignores every budget. */
  timeDisabled: boolean;
  /** Null for the last stage: nothing runs after it, so nothing is relaxed. */
  relaxation: NumberFieldProps | null;
};

function StageRow({
  label, sense, time, onTimeChange, timeDisabled, relaxation,
}: StageRowProps): JSX.Element {
  return (
    <HStack justify="space-between" align="center" py={3} gap={4}>
      <VStack align="start" gap={0}>
        <Text fontSize="sm" fontWeight="500">{label}</Text>
        <Text fontSize="xs" fontFamily="mono" color="fg.label" fontWeight="label">{sense}</Text>
      </VStack>
      <HStack gap={4} align="start">
        {relaxation
          ? <NumberField {...relaxation} />
          : (
            // 40px is a number input's height, so the dash keeps their line.
            <HStack width={FIELD_WIDTH} height="40px" justify="flex-end">
              <Text fontSize="sm" color="fg.subtle">—</Text>
            </HStack>
          )}
        <NumberField
          value={time}
          onChange={onTimeChange}
          min={1}
          step={1}
          disabled={timeDisabled}
        />
      </HStack>
    </HStack>
  );
}

type DefaultsBarProps = {
  /** What the panel's defaults are, or what its values add up to */
  children: ReactNode;
  /** The panel already holds its defaults, or holds nothing they apply to. */
  restoreDisabled: boolean;
  onRestore: () => void;
  onEdit: () => void;
};

/** The foot of a panel whose starting values come from the settings dialog */
function DefaultsBar({
  children, restoreDisabled, onRestore, onEdit,
}: DefaultsBarProps): JSX.Element {
  return (
    <HStack justify="space-between" align="center" py={3} gap={4} flexWrap="wrap">
      <Text fontSize="xs" color="fg.muted">{children}</Text>
      <HStack gap={2}>
        <Button size="xs" variant="ghost" disabled={restoreDisabled} onClick={onRestore}>
          <RotateCcw /> Restaurar padrão
        </Button>
        <Button size="xs" variant="ghost" onClick={onEdit}>
          <Settings /> Alterar padrão
        </Button>
      </HStack>
    </HStack>
  );
}

function stageTimesTotal(times: number[], unlimited: boolean): string {
  if (unlimited) return 'sem limite';
  return isStageTimes(times) ? formatDuration(totalTime(times)) : '—';
}

const CATEGORY_LIST = new Intl.ListFormat('pt-BR', { type: 'conjunction' });

interface SolverSetupPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
  /** Opens the settings dialog on the given tab */
  onEditDefaults: (tab: SettingsTab) => void;
}

export function SolverSetupPage({
  onGoTo,
  pendingJump,
  onEditDefaults,
}: SolverSetupPageProps): JSX.Element {
  const dataset = useData();
  const {
    maxTeachingOverload, setMaxTeachingOverload,
    maxImbalance, setMaxImbalance,
    maxDisciplineRepetition, setMaxDisciplineRepetition,
    maxPdsRepetition, setMaxPdsRepetition,
    professors,
    excludedCategories, setExcludedCategories, categories,
    stageTimes, setStageTimes, defaultStageTimes,
  } = dataset;

  const categoryCodes: string[] = useMemo(
    () => categoryOptions(categories, professors, excludedCategories),
    [categories, professors, excludedCategories]
  );
  const defaultExcluded: string[] = defaultExcludedCategories(categories);
  const timesAtDefault: boolean = sameStageTimes(stageTimes, defaultStageTimes);

  const {
    result, error, problems, anchor, scrollToAnchor, reset, succeed, fail, failWith,
  } = useRunOutcome<SolverResponse>('solver');
  const readiness = useDatasetReadiness('solver_run_attempted');

  const [activeJobId, setActiveJobId] = usePersistentState<string | null>('solver_job_id', null);
  const [progress, setProgress] = useState<SolveProgress | null>(null);

  // Which run the stored result belongs to: its job id keys the edit draft, its
  // fingerprint says whether today's tables are the ones it was solved on.
  const [runMeta, setRunMeta] = usePersistentState<RunMeta | null>('solver_run_meta', null);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [confirmingRun, setConfirmingRun] = useState<boolean>(false);
  // Read per render, not memoized: the editor writes the draft behind React's back.
  // The summary is a few bytes, kept apart from the draft for this read.
  const draft: DraftSummary | null = result ? draftSummary(runMeta?.jobId ?? null) : null;
  const editChanges: number = draft?.changed ?? 0;

  const [issued, setIssued] = useState<IssuedCommand | null>(null);
  const pending: SolveCommand | null = pendingCommand(issued, progress);

  // A job id left in storage means a solve is still running: come back up loading, not idle.
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem('solver_job_id');
      return !!stored && stored !== 'null';
    }
    return false;
  });

  const [showLogs, setShowLogs] = usePersistentState<boolean>('solver_show_logs', false);

  const [obj1Relaxation, setObj1Relaxation] = usePersistentState<number>(
    'solver_obj1_relaxation',
    DEFAULTS.relaxation[0]
  );
  const [obj2Relaxation, setObj2Relaxation] = usePersistentState<number>(
    'solver_obj2_relaxation',
    DEFAULTS.relaxation[1]
  );
  const [obj3Relaxation, setObj3Relaxation] = usePersistentState<number>(
    'solver_obj3_relaxation',
    DEFAULTS.relaxation[2]
  );

  const [noTimeLimit, setNoTimeLimit] = usePersistentState<boolean>(
    'solver_no_time_limit',
    DEFAULTS.noTimeLimit
  );

  const slackHint = (v: number): string => `${formatFixed((1 - v) * 100, 1)}% de folga`;
  // Indexed as STAGES; null for the last stage, which has nothing after it to relax for.
  const relaxations: (NumberFieldProps | null)[] = [
    {
      value: obj1Relaxation, onChange: setObj1Relaxation,
      min: 0, max: 1, step: 0.01, formatHint: slackHint,
    },
    {
      value: obj2Relaxation, onChange: setObj2Relaxation,
      min: 0, max: 1, step: 0.01, formatHint: slackHint,
    },
    { value: obj3Relaxation, onChange: setObj3Relaxation, min: 0, step: 1 },
    null,
  ];

  const endRun = (): void => {
    setActiveJobId(null);
    setProgress(null);
    setIssued(null);
    setLoading(false);
  };

  useSolveJobPolling(
    activeJobId,
    (data: SolveJobStatusResponse): void => {
      setProgress(data.progress ?? null);

      if (data.status === 'COMPLETED' && data.data) {
        succeed(data.data);
        endRun();
      } else if (data.status === 'FAILED') {
        // A failed job reports through its record, not through an HTTP error.
        const { message, problems: core } = failedJob(data);
        failWith(message, core);
        endRun();
      }
    },
    (e: unknown): void => {
      // The page stops waiting, so the run must not hold a solver slot until
      // its lease lapses. Best effort: the API is likely what failed.
      if (activeJobId) {
        commandSolve(activeJobId, 'abort').catch((error: unknown) => {
          console.error(`Error aborting solve job ${activeJobId} after its polls failed:`, error);
        });
      }
      fail(e);
      endRun();
    },
  );

  // The bar sits at the foot of a form taller than the viewport, so a run would
  // start off screen. Two traps: a sticky element counts as in view and never
  // scrolls itself, hence the anchor below it; and a queued bar is one line that
  // grows by its own height, so the scroll waits for the first progress.
  const barIsLive: boolean = loading && progress !== null;

  const [runSpot, setRunSpot] = useState<HTMLDivElement | null>(null);
  const [floating, setFloating] = useState<boolean>(false);
  useEffect(() => {
    if (!runSpot) return;
    const observer = new IntersectionObserver(([entry]) => {
      setFloating(!entry.isIntersecting && entry.boundingClientRect.top > 0);
    });
    observer.observe(runSpot);
    return () => observer.disconnect();
  }, [runSpot]);

  useEffect(() => {
    if (!barIsLive) return;
    scrollToAnchor();
  }, [barIsLive, scrollToAnchor]);

  const sendCommand = async (command: 'skip' | 'abort'): Promise<void> => {
    if (!activeJobId) return;
    setIssued({ command, stageKey: progress?.stage_key ?? '' });
    try {
      await commandSolve(activeJobId, command);
    } catch (e: unknown) {
      toaster.create({
        title: command === 'skip' ? 'Não foi possível avançar' : 'Não foi possível interromper',
        description: describeException(e),
        type: 'error',
        duration: 5000,
        closable: true,
      });
      setIssued(null);
    }
  };

  const stageParams = (): StageParams[] => stageTimes.map(
    (time, index) => ({ time, relaxation: relaxations[index]?.value ?? 0 }),
  );

  const startRun = async (): Promise<void> => {
    setLoading(true);
    setProgress(null);

    try {
      const payload: DatasetPayload = serializeDataset(dataset);
      const stages: StageParams[] = stageParams();
      // A refused submit (queue full, network) must leave the result and its
      // draft in place: nothing would be running to replace them.
      const submitted = await submitSolve(payload, stages, noTimeLimit);
      if (runMeta) discardDraft(runMeta.jobId);
      reset();
      setEditorOpen(false);
      rememberSnapshot(submitted.job_id, { payload, stages, noTimeLimit });
      setRunMeta({
        jobId: submitted.job_id, fingerprint: payloadFingerprint(payload), stages, noTimeLimit,
      });
      // Loading stays on: the poll below owns it until the job ends.
      setActiveJobId(submitted.job_id);
    } catch (e: unknown) {
      fail(e);
      setLoading(false);
    }
  };

  const handleRun = async (): Promise<void> => {
    readiness.markRunAttempted();

    if (readiness.incomplete) {
      toaster.create({
        title: "Faltam dados de entrada",
        description: "O otimizador precisa dos dados de professores, disciplinas, turmas e "
          + "elegibilidade antes de executar. Veja os detalhes acima do botão de execução.",
        type: "error",
        duration: 6000,
        closable: true,
      });
      return;
    }

    // A new solve replaces the result its edits were made on.
    if (draft) {
      setConfirmingRun(true);
      return;
    }
    await startRun();
  };

  // Stable, like the logs toggle, so the memoized results panel skips the editor's open and close.
  const openEditor = useStableCallback((): void => {
    if (!runMeta || !result) return;
    if (!recallSnapshot(runMeta.jobId)) {
      // After a reload the sent data is gone: only today's tables, if unchanged, can stand in.
      const current: DatasetPayload = serializeDataset(dataset);
      if (payloadFingerprint(current) !== runMeta.fingerprint) {
        toaster.create({
          title: 'Não foi possível abrir a edição',
          description: 'Os dados mudaram desde a otimização. Otimize novamente para editar esta solução.',
          type: 'error',
          duration: 8000,
          closable: true,
        });
        return;
      }
      rememberSnapshot(runMeta.jobId, {
        payload: current, stages: runMeta.stages, noTimeLimit: runMeta.noTimeLimit,
      });
    }
    setEditorOpen(true);
  });
  const toggleLogs = useStableCallback((): void => setShowLogs(prev => !prev));

  const editSnapshot: SolveSnapshot | null = editorOpen && runMeta ? recallSnapshot(runMeta.jobId) : null;

  return (
    <Box px={6} py={3} maxW="1800px">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={4}>
        Configuração do otimizador
      </Heading>

      <Separator mb={6} />

      <ClassLabel>Categorias de professores</ClassLabel>
      <Panel>
        <HStack justify="space-between" align="center" py={3} gap={4}>
          <Text fontSize="sm" fontWeight="500">Categorias excluídas da otimização</Text>
          <CategorySelect
            options={categoryCodes}
            value={excludedCategories}
            onChange={setExcludedCategories}
          />
        </HStack>
        <Separator />
        <DefaultsBar
          restoreDisabled={sameCodeSet(excludedCategories, defaultExcluded)}
          onRestore={() => setExcludedCategories(defaultExcluded)}
          onEdit={() => onEditDefaults('categories')}
        >
          Excluídas por padrão:{' '}
          <Text as="span" fontWeight="600" color="fg">
            {defaultExcluded.length > 0
              ? CATEGORY_LIST.format(defaultExcluded.map(code => categoryLabel(categories, code)))
              : 'nenhuma'}
          </Text>
        </DefaultsBar>
      </Panel>

      <ClassLabel>Limites das restrições</ClassLabel>
      <Panel>
        <ParamInput
          label="Carga horária excedente máxima (TO)"
          value={maxTeachingOverload}
          onChange={setMaxTeachingOverload}
          min={0}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Desbalanceamento máximo (Δ)"
          value={maxImbalance}
          onChange={setMaxImbalance}
          min={0}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Repetição máxima de disciplina por ano (DR)"
          value={maxDisciplineRepetition}
          onChange={setMaxDisciplineRepetition}
          min={1}
          step={1}
        />
        <Separator />
        <ParamInput
          label="Repetição máxima de turmas de PDS por semestre (PDS)"
          value={maxPdsRepetition}
          onChange={setMaxPdsRepetition}
          min={1}
          step={1}
        />
      </Panel>

      <HStack justify="space-between" align="center" mb={2} gap={4} flexWrap="wrap">
        <HStack gap={5} align="center">
          <ClassLabel mb={0}>Etapas da otimização</ClassLabel>
          <Checkbox.Root
            size="sm"
            checked={noTimeLimit}
            onCheckedChange={(details) => setNoTimeLimit(details.checked === true)}
          >
            <Checkbox.HiddenInput />
            <Checkbox.Control />
            <Checkbox.Label fontSize="xs" color="fg.muted" fontWeight="500">
              Sem limite de tempo
            </Checkbox.Label>
          </Checkbox.Root>
        </HStack>
        {/* pr matches Panel's px, which is what puts a caption over its field. */}
        <HStack gap={4} pr={4}>
          <ColumnLabel>Fator de relaxação</ColumnLabel>
          <ColumnLabel>Tempo máximo [s]</ColumnLabel>
        </HStack>
      </HStack>
      <Panel>
        {STAGES.map((stage, index) => (
          <Fragment key={stage.label}>
            {index > 0 && <Separator />}
            <StageRow
              label={stage.label}
              sense={stage.sense}
              time={stageTimes[index]}
              onTimeChange={(time) => setStageTimes(times => withStageTime(times, index, time))}
              timeDisabled={noTimeLimit}
              relaxation={relaxations[index]}
            />
          </Fragment>
        ))}
        <Separator />
        <DefaultsBar
          restoreDisabled={noTimeLimit || timesAtDefault}
          onRestore={() => setStageTimes(defaultStageTimes)}
          onEdit={() => onEditDefaults('stageTimes')}
        >
          Tempo total:{' '}
          <Text as="span" fontWeight="600" color="fg">
            {stageTimesTotal(stageTimes, noTimeLimit)}
          </Text>
          {!noTimeLimit && timesAtDefault && ' · padrão'}
        </DefaultsBar>
      </Panel>

      {readiness.show && <DataReadinessNotice issues={readiness.issues} action="a otimização" />}

      {loading ? (
        <SolveProgressBar
          progress={progress}
          onSkip={() => void sendCommand('skip')}
          onAbort={() => void sendCommand('abort')}
          pendingCommand={pending}
        />
      ) : (
        <>
          {/* Floats over the form until its own spot scrolls into view, where
              the progress bar will take its place. The row spans the page, so
              only the button may catch clicks. */}
          <Flex justify="flex-end" mb={5} position="sticky" bottom={6} zIndex={2} pointerEvents="none">
            <Button
              colorPalette="brand"
              onClick={handleRun}
              title={readiness.incomplete ? 'Faltam dados de entrada — veja a lista acima.' : undefined}
              pointerEvents="auto"
              boxShadow={floating ? 'lg' : 'none'}
              transition="box-shadow 0.2s"
            >
              <Icon as={Play} boxSize={4} /> Executar otimizador
            </Button>
          </Flex>
          <div ref={setRunSpot} style={{ height: '1px' }} />
        </>
      )}

      <div ref={anchor} style={{ paddingBottom: '1px' }} />

      {result && (
        <ResultPanel
          result={result}
          showLogs={showLogs}
          onToggleLogs={toggleLogs}
          onEdit={runMeta ? openEditor : undefined}
          editChanges={editChanges}
        />
      )}

      <ProblemBanner
        title={`${problems?.length ?? 0} conflito(s) com as regras de validação`}
        error={error}
        problems={problems}
        onGoTo={onGoTo}
        pendingJump={pendingJump}
      />

      <ConfirmDialog
        open={confirmingRun}
        title="Descartar as alterações da solução?"
        confirmLabel="Executar e descartar"
        destructive
        onCancel={() => setConfirmingRun(false)}
        onConfirm={() => {
          setConfirmingRun(false);
          void startRun();
        }}
      >
        {editChanges > 0
          ? <>A solução atual tem {countLabel(editChanges, 'alteração feita', 'alterações feitas')} na edição.</>
          : 'A solução atual tem um rascunho de edição, com turmas fixadas ou passos desfeitos.'}
        {' '}Executar o otimizador de novo substitui essa solução e descarta o rascunho.
        {editChanges > 0 && ' Exporte o CSV antes se quiser guardá-las.'}
      </ConfirmDialog>

      {editorOpen && runMeta && editSnapshot && result && (
        <SolutionEditor
          jobId={runMeta.jobId}
          solution={result.solution.content as string}
          globalResults={result.reports.global_results}
          professorResults={result.reports.professors_results}
          snapshot={editSnapshot}
          fingerprint={runMeta.fingerprint}
          onClose={() => setEditorOpen(false)}
          onGoTo={onGoTo}
        />
      )}
    </Box>
  );
}
