import {
  useState,
  useEffect,
  useMemo,
  type ReactNode,
  type JSX,
  type KeyboardEvent,
  type ClipboardEvent,
} from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Separator, NumberInput, Icon, Checkbox, Select, Portal, createListCollection,
} from '@chakra-ui/react';
import { Play } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useRunOutcome } from '@/hooks/useRunOutcome';
import { useDatasetReadiness } from '@/hooks/useDatasetReadiness';
import { commandSolve, fetchSolveStatus, submitSolve } from '@/api/client';
import { ResultPanel } from '@/components/results/ResultPanel';
import { SolveProgressBar } from '@/components/SolveProgress';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { toaster } from '@/components/ui/toaster-instance';
import { asProblems, describeException } from '@/utils/apiError';
import { categoryLabel, categoryOptions } from '@/utils/professorCategories';
import { ProblemBanner } from '@/components/ProblemBanner';
import type { PendingJump } from '@/components/ProblemList';
import type { ErrorLocation } from '@/utils/errorLocation';
import type {
  SolverResponse,
  SolveProgress,
  SolveJobStatusResponse
} from '@/types/solver';
import {
  formatDecimal, formatFixed, normalizePastedNumber, NUMBER_FORMAT_OPTIONS,
  NUMBER_LOCALE,
} from '@/utils/numberFormat';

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
  disabled?: boolean;
  formatHint?: (value: number) => string;
};

// pt-BR reads a point as a thousands separator: "0.95" would become 95 and be
// clamped silently. Inserted as text so the field's own input handling runs.
function insertText(text: string): void {
  document.execCommand('insertText', false, text);
}

function typePointAsComma(e: KeyboardEvent<HTMLInputElement>): void {
  if (e.key !== '.') return;
  e.preventDefault();
  insertText(',');
}

function pasteAsNumber(e: ClipboardEvent<HTMLInputElement>): void {
  e.preventDefault();
  insertText(normalizePastedNumber(e.clipboardData.getData('text')));
}

function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled = false,
  formatHint,
}: NumberFieldProps): JSX.Element {
  return (
    <VStack align="end" gap={1} width={FIELD_WIDTH}>
      <NumberInput.Root
        // An emptied field holds NaN, which would print into the input as "NaN".
        value={Number.isNaN(value) ? '' : formatDecimal(value)}
        onValueChange={(e) => onChange(e.valueAsNumber)}
        locale={NUMBER_LOCALE}
        formatOptions={NUMBER_FORMAT_OPTIONS}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        width="100%"
      >
        <NumberInput.Input onKeyDown={typePointAsComma} onPaste={pasteAsNumber} />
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
        <Text fontSize="xs" fontFamily="mono" color="fg.muted">{sense}</Text>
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

interface SolverSetupPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
}

export function SolverSetupPage({
  onGoTo,
  pendingJump,
}: SolverSetupPageProps): JSX.Element {
  const dataset = useData();
  const {
    maxTeachingOverload, setMaxTeachingOverload,
    maxImbalance, setMaxImbalance,
    maxDisciplineRepetition, setMaxDisciplineRepetition,
    maxPdsRepetition, setMaxPdsRepetition,
    professors,
    excludedCategories, setExcludedCategories, categories,
  } = dataset;

  const categoryCodes: string[] = useMemo(
    () => categoryOptions(categories, professors, excludedCategories),
    [categories, professors, excludedCategories]
  );

  const {
    result, error, problems, anchor, scrollToAnchor, reset, succeed, fail, failWith,
  } = useRunOutcome<SolverResponse>('solver');
  const readiness = useDatasetReadiness('solver_run_attempted');

  const [activeJobId, setActiveJobId] = usePersistentState<string | null>('solver_job_id', null);
  const [progress, setProgress] = useState<SolveProgress | null>(null);

  // The objective a command was issued against, so a skip stops reading as
  // pending the moment the solver has moved on. An abort holds until the job
  // ends, since nothing after it changes.
  const [issued, setIssued] = useState<{ command: 'skip' | 'abort'; stageKey: string } | null>(
    null
  );
  const pendingCommand: 'skip' | 'abort' | null =
    issued && (issued.command === 'abort' || issued.stageKey === progress?.stage_key)
      ? issued.command
      : null;

  // A job id left in storage means a solve is still running: come back up loading, not idle.
  const [loading, setLoading] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const stored = sessionStorage.getItem('solver_job_id');
      return !!stored && stored !== 'null';
    }
    return false;
  });

  const [showLogs, setShowLogs] = usePersistentState<boolean>('solver_show_logs', false);

  // Budgets, not caps: a stage that ends early hands its leftover on, so only
  // the ratio matters.
  const [obj1MaxTime, setObj1MaxTime] = usePersistentState<number>('solver_obj1_time', 50);
  const [obj2MaxTime, setObj2MaxTime] = usePersistentState<number>('solver_obj2_time', 10);
  const [obj3MaxTime, setObj3MaxTime] = usePersistentState<number>('solver_obj3_time', 50);
  const [obj4MaxTime, setObj4MaxTime] = usePersistentState<number>('solver_obj4_time', 10);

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

  const [noTimeLimit, setNoTimeLimit] = usePersistentState<boolean>(
    'solver_no_time_limit',
    false
  );

  useEffect(() => {
    if (!activeJobId) return;

    let isSubscribed = true;

    const endRun = (): void => {
      setActiveJobId(null);
      setProgress(null);
      setIssued(null);
      setLoading(false);
    };

    const pollJobStatus = async (): Promise<void> => {
      try {
        const data: SolveJobStatusResponse = await fetchSolveStatus(activeJobId);
        if (!isSubscribed) return;

        setProgress(data.progress ?? null);

        if (data.status === 'COMPLETED' && data.data) {
          succeed(data.data);
          endRun();
        } else if (data.status === 'FAILED') {
          // A failed job reports through its record, not through an HTTP error,
          // and carries both halves: the solver's own message, and the
          // infeasibility core naming the clashing bounds on professors' rows.
          failWith(
            data.error
              || 'O otimizador parou sem produzir uma solução e não informou o motivo.',
            data.problems?.length ? asProblems(data.problems) : null,
          );
          endRun();
        }
      } catch (e: unknown) {
        if (!isSubscribed) return;
        fail(e);
        endRun();
      }
    };

    void pollJobStatus();

    // One second, not three: the bar interpolates between polls, but an
    // objective boundary landing mid-interval must not sit stale on screen.
    const interval = setInterval(() => void pollJobStatus(), 1000);

    return () => {
      isSubscribed = false;
      clearInterval(interval);
    };
  }, [activeJobId, setActiveJobId, succeed, fail, failWith]);

  // The bar sits at the foot of a form taller than the viewport, so a run would
  // start off screen. Two traps: a sticky element counts as in view and never
  // scrolls itself, hence the anchor below it; and a queued bar is one line that
  // grows by its own height, so the scroll waits for the first progress.
  const barIsLive: boolean = loading && progress !== null;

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

    setLoading(true);
    reset();
    setProgress(null);

    try {
      const submitted = await submitSolve(
        dataset,
        [
          { time: obj1MaxTime, relaxation: obj1Relaxation },
          { time: obj2MaxTime, relaxation: obj2Relaxation },
          { time: obj3MaxTime, relaxation: obj3Relaxation },
          { time: obj4MaxTime, relaxation: 0 },
        ],
        noTimeLimit,
      );
      // Loading stays on: the poll below owns it until the job ends.
      setActiveJobId(submitted.job_id);
    } catch (e: unknown) {
      fail(e);
      setLoading(false);
    }
  };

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
        <StageRow
          label="Objetivo 1 (satisfação global)"
          sense="maximizar"
          time={obj1MaxTime}
          onTimeChange={setObj1MaxTime}
          timeDisabled={noTimeLimit}
          relaxation={{
            value: obj1Relaxation,
            onChange: setObj1Relaxation,
            min: 0,
            max: 1,
            step: 0.01,
            formatHint: (v: number) => `${formatFixed((1 - v) * 100, 1)}% de folga`,
          }}
        />
        <Separator />
        <StageRow
          label="Objetivo 2 (equilíbrio da satisfação)"
          sense="maximizar"
          time={obj2MaxTime}
          onTimeChange={setObj2MaxTime}
          timeDisabled={noTimeLimit}
          relaxation={{
            value: obj2Relaxation,
            onChange: setObj2Relaxation,
            min: 0,
            max: 1,
            step: 0.01,
            formatHint: (v: number) => `${formatFixed((1 - v) * 100, 1)}% de folga`,
          }}
        />
        <Separator />
        <StageRow
          label="Objetivo 3 (fragmentação global)"
          sense="minimizar"
          time={obj3MaxTime}
          onTimeChange={setObj3MaxTime}
          timeDisabled={noTimeLimit}
          relaxation={{
            value: obj3Relaxation,
            onChange: setObj3Relaxation,
            min: 0,
            step: 1,
          }}
        />
        <Separator />
        <StageRow
          label="Objetivo 4 (equilíbrio da fragmentação)"
          sense="minimizar"
          time={obj4MaxTime}
          onTimeChange={setObj4MaxTime}
          timeDisabled={noTimeLimit}
          relaxation={null}
        />
      </Panel>

      {readiness.show && <DataReadinessNotice issues={readiness.issues} action="a otimização" />}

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
          title={readiness.incomplete ? 'Faltam dados de entrada — veja a lista acima.' : undefined}
        >
          <Icon as={Play} boxSize={4} /> Executar otimizador
        </Button>
      )}

      <div ref={anchor} style={{ paddingBottom: '1px' }} />

      {result && (
        <ResultPanel
          result={result}
          showLogs={showLogs}
          onToggleLogs={() => setShowLogs(prev => !prev)}
        />
      )}

      <ProblemBanner
        title={`${problems?.length ?? 0} conflito(s) com as regras de validação`}
        error={error}
        problems={problems}
        onGoTo={onGoTo}
        pendingJump={pendingJump}
      />
    </Box>
  );
}
