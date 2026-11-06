import {
  Fragment,
  useState,
  useEffect,
  useMemo,
  useRef,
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
import { clearStoredOutcome, useRunOutcome } from '@/hooks/useRunOutcome';
import { useDatasetReadiness } from '@/hooks/useDatasetReadiness';
import {
  commandSolve, isJobGone, payloadFingerprint, serializeDataset, submitSolve,
  type DatasetPayload, type StageParams,
} from '@/api/client';
import { useSolveJobPolling } from '@/hooks/useSolveJobPolling';
import { stageParams, useSolverSettings } from '@/hooks/useSolverSettings';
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
  SolveJobStatus,
  SolvePause,
  SolveProgress,
  SolveJobStatusResponse
} from '@/types/solver';
import { formatFixed, isFilled } from '@/utils/numberFormat';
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
  /** Códigos de categoria a oferecer, na ordem do menu */
  options: string[];
  /** Códigos atualmente excluídos */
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
  /** Sentido da otimização, com o texto das tabelas de resultados */
  sense: 'maximizar' | 'minimizar';
  time: number;
  onTimeChange: (value: number) => void;
  /** `true` sem limite de tempo: a execução ignora os orçamentos */
  timeDisabled: boolean;
  /** Null na última etapa, que não tem fator de relaxação */
  relaxation: NumberFieldProps | null;
};

// “Eu sou o Pão da vida. Vossos pais, no deserto, comeram o maná e morreram.
// Este é o pão que desceu do céu, para que não morra todo aquele que dele
// comer. Eu sou o Pão vivo que desceu do céu. Quem comer deste pão viverá
// eternamente. E o pão, que eu hei de dar, é a minha carne para a salvação do
// mundo.”
// Jo 6,48-52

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
            // 40px é a altura de um NumberField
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
  /** Resumo dos valores do painel ou dos seus padrões */
  children: ReactNode;
  /** `true` se o painel já está no padrão ou não há a que aplicá-lo */
  restoreDisabled: boolean;
  onRestore: () => void;
  onEdit: () => void;
};

/** Rodapé de um painel cujos valores iniciais vêm do diálogo de configurações */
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

const SOLVE_JOB_KEY = 'solver_job_id';
const SOLVE_META_KEY = 'solver_run_meta';

/**
 * Entrega ao sessionStorage uma execução aceita depois de a página desmontar, no formato dos
 * estados persistentes: ao voltar, a página a retoma e o App mantém seu prazo de acompanhamento.
 */
function adoptOrphanedRun(meta: RunMeta): void {
  try {
    clearStoredOutcome('solver');
    sessionStorage.setItem(SOLVE_META_KEY, JSON.stringify(meta));
    sessionStorage.setItem(SOLVE_JOB_KEY, JSON.stringify(meta.jobId));
  } catch (error: unknown) {
    console.error(`Error keeping solve job ${meta.jobId} after the page unmounted:`, error);
    toaster.create({
      title: 'Não foi possível acompanhar a execução',
      description: 'A execução começou, mas o navegador não guardou seu identificador. '
        + 'Ela termina sozinha em alguns minutos; execute o otimizador novamente.',
      type: 'error',
      duration: 8000,
      closable: true,
    });
  }
}

const COMMAND_FAILED: Record<SolveCommand, string> = {
  skip: 'Não foi possível avançar',
  abort: 'Não foi possível interromper',
  pause: 'Não foi possível pausar',
  resume: 'Não foi possível continuar',
};

/** Uma execução pausada, como o registro PAUSED a reporta */
interface PausedRun {
  pause: SolvePause;
  /** Melhor solução até agora; null se ainda não há uma ou se o relatório falhou */
  snapshot: SolverResponse | null;
  /** Por que o relatório da pausa falhou */
  error: string | null;
}

interface SolverSetupPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
  /** Abre o diálogo de configurações na aba indicada */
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

  const [activeJobId, setActiveJobId] = usePersistentState<string | null>(SOLVE_JOB_KEY, null);
  const [progress, setProgress] = useState<SolveProgress | null>(null);

  // Execução do resultado guardado: o job id indexa o rascunho de edição, e a impressão digital
  // diz se as tabelas atuais são as que ela usou.
  const [runMeta, setRunMeta] = usePersistentState<RunMeta | null>(SOLVE_META_KEY, null);
  const [editorOpen, setEditorOpen] = useState<boolean>(false);
  const [confirmingRun, setConfirmingRun] = useState<boolean>(false);
  // Lido a cada renderização, sem memo: o editor grava o rascunho às costas do React.
  const draft: DraftSummary | null = result ? draftSummary(runMeta?.jobId ?? null) : null;
  const editChanges: number = draft?.changed ?? 0;

  const [issued, setIssued] = useState<IssuedCommand | null>(null);
  const [jobStatus, setJobStatus] = useState<SolveJobStatus | undefined>(undefined);
  // Só enquanto a execução está PAUSED: a melhor solução até agora e o estado da pausa.
  const [paused, setPaused] = useState<PausedRun | null>(null);
  const pending: SolveCommand | null = pendingCommand(issued, progress, jobStatus, paused?.pause);

  // Um job id guardado indica execução em andamento: a página volta carregando.
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem(SOLVE_JOB_KEY);
      return !!stored && stored !== 'null';
    }
    return false;
  });

  const [showLogs, setShowLogs] = usePersistentState<boolean>('solver_show_logs', false);

  const settings = useSolverSettings();
  const {
    obj1Relaxation, setObj1Relaxation, obj2Relaxation, setObj2Relaxation,
    obj3Relaxation, setObj3Relaxation, noTimeLimit, setNoTimeLimit,
  } = settings;

  const slackHint = (v: number): string => `${formatFixed((1 - v) * 100, 1)}% de folga`;
  // Indexado como STAGES; null na última etapa, que não tem fator de relaxação.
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
    setJobStatus(undefined);
    setPaused(null);
    setLoading(false);
  };

  useSolveJobPolling(
    activeJobId,
    (data: SolveJobStatusResponse): void => {
      setProgress(data.progress ?? null);
      setJobStatus(data.status);
      const pause = data.status === 'PAUSED' ? data.pause : undefined;
      // O relatório não muda na pausa: um objeto novo a cada consulta
      // redesenharia os gráficos uma vez por segundo.
      setPaused((prev) => {
        if (!pause) return null;
        if (prev) return { ...prev, pause };
        return { pause, snapshot: data.data ?? null, error: data.error ?? null };
      });

      if (data.status === 'COMPLETED' && data.data) {
        succeed(data.data);
        endRun();
      } else if (data.status === 'COMPLETED') {
        failWith('O otimizador terminou, mas não devolveu a solução. Execute-o novamente.', null);
        endRun();
      } else if (data.status === 'FAILED') {
        // Um job que falhou reporta pelo seu registro, não por erro HTTP.
        const { message, problems: core } = failedJob(data);
        failWith(message, core);
        endRun();
      }
    },
    (e: unknown): void => {
      // A página parou de esperar: a execução não pode ocupar a vaga do otimizador até o prazo
      // de acompanhamento expirar. Melhor esforço, pois a API provavelmente caiu.
      if (activeJobId && !isJobGone(e)) {
        commandSolve(activeJobId, 'abort').catch((error: unknown) => {
          console.error(`Error aborting solve job ${activeJobId} after its polls failed:`, error);
        });
      }
      fail(e);
      endRun();
    },
  );

  // Rola até a barra, que fica no fim de um formulário mais alto que a janela. Armadilhas: um
  // elemento sticky conta como visível e nunca rola, daí a âncora abaixo dele; e a barra cresce
  // enquanto está na fila, então a rolagem espera o primeiro progresso.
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

  const sendCommand = async (command: SolveCommand): Promise<void> => {
    if (!activeJobId) return;
    setIssued({ command, stageKey: progress?.stage_key ?? '' });
    try {
      await commandSolve(activeJobId, command);
    } catch (e: unknown) {
      toaster.create({
        title: COMMAND_FAILED[command],
        description: describeException(e),
        type: 'error',
        duration: 5000,
        closable: true,
      });
      setIssued(null);
    }
  };

  const mounted = useRef<boolean>(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const startRun = async (): Promise<void> => {
    setLoading(true);
    setProgress(null);

    try {
      const payload: DatasetPayload = serializeDataset(dataset);
      const stages: StageParams[] = stageParams(stageTimes, settings);
      // Um envio recusado (fila cheia, rede) mantém o resultado e o rascunho: nada vai
      // substituí-los.
      const submitted = await submitSolve(payload, stages, noTimeLimit);
      if (runMeta) discardDraft(runMeta.jobId);
      rememberSnapshot('solve', submitted.job_id, { payload, stages, noTimeLimit });
      const meta: RunMeta = {
        jobId: submitted.job_id, fingerprint: payloadFingerprint(payload), stages, noTimeLimit,
      };
      // Trocar de aba durante o envio desmonta a página: os setters abaixo seriam perdidos.
      if (!mounted.current) {
        adoptOrphanedRun(meta);
        return;
      }
      reset();
      setEditorOpen(false);
      setRunMeta(meta);
      // O carregamento continua: a consulta abaixo o controla até o job terminar.
      setActiveJobId(submitted.job_id);
    } catch (e: unknown) {
      if (!mounted.current) {
        toaster.create({
          title: 'Não foi possível iniciar a execução',
          description: describeException(e),
          type: 'error',
          duration: 8000,
          closable: true,
        });
        return;
      }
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

    const numbers: number[] = [
      maxTeachingOverload, maxImbalance, maxDisciplineRepetition, maxPdsRepetition,
      obj1Relaxation, obj2Relaxation, obj3Relaxation, ...stageTimes,
    ];
    if (!numbers.every(isFilled)) {
      toaster.create({
        title: 'Há campos numéricos vazios',
        description: 'Preencha todos os limites, fatores de relaxação e tempos das etapas '
          + 'antes de executar o otimizador.',
        type: 'error',
        duration: 6000,
        closable: true,
      });
      return;
    }

    // Uma nova execução substitui o resultado que o rascunho edita.
    if (draft) {
      setConfirmingRun(true);
      return;
    }
    await startRun();
  };

  // Estável, para o painel de resultados memoizado não re-renderizar ao abrir e fechar o editor.
  const openEditor = useStableCallback((): void => {
    if (!runMeta || !result) return;
    if (!recallSnapshot('solve', runMeta.jobId)) {
      // Após recarregar, o payload enviado se perdeu: só as tabelas atuais, se inalteradas,
      // o substituem.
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
      rememberSnapshot('solve', runMeta.jobId, {
        payload: current, stages: runMeta.stages, noTimeLimit: runMeta.noTimeLimit,
      });
    }
    setEditorOpen(true);
  });
  const toggleLogs = useStableCallback((): void => setShowLogs(prev => !prev));

  const editSnapshot: SolveSnapshot | null = editorOpen && runMeta ? recallSnapshot('solve', runMeta.jobId) : null;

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
          onPause={() => void sendCommand('pause')}
          onResume={() => void sendCommand('resume')}
          pause={paused?.pause ?? null}
          best={paused?.snapshot?.reports.global_results ?? null}
          pendingCommand={pending}
        />
      ) : (
        <>
          {/* Flutua sobre o formulário até seu lugar aparecer, onde a barra de progresso assume.
              A linha ocupa a largura toda: só o botão recebe cliques. */}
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

      {paused && (
        paused.snapshot ? (
          <ResultPanel result={paused.snapshot} showLogs={showLogs} onToggleLogs={toggleLogs} />
        ) : (
          <Text fontSize="sm" color="fg.muted" textAlign="center" py={6}>
            {paused.error ?? 'A otimização ainda não encontrou solução; não há relatório a exibir.'}
          </Text>
        )
      )}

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
        title={countLabel(
          problems?.length ?? 0, 'problema impede a execução', 'problemas impedem a execução',
        )}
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
        {editChanges > 0 && ' Exporte a solução antes se quiser guardá-las.'}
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
