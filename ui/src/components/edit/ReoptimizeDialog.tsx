import { useMemo, type JSX } from 'react';
import { Box, Button, CloseButton, Dialog, Portal, Text, chakra } from '@chakra-ui/react';
import { Pin } from 'lucide-react';
import { ProblemBanner } from '@/components/ProblemBanner';
import { SolveProgressBar } from '@/components/SolveProgress';
import { NewFigure, Note, Overline } from '@/components/edit/primitives';
import { FONT_SIZE } from '@/components/edit/style';
import type { Reoptimization, ReoptimizationControls } from '@/hooks/useReoptimization';
import type { ApiProblem } from '@/types/solver';
import type { ErrorLocation } from '@/utils/errorLocation';
import { countLabel, fmt } from '@/utils/edit/format';
import type { Move } from '@/utils/edit/history';
import type { EditModel } from '@/utils/edit/model';
import {
  ROUNDING, allStats, objectiveDelta, objectives, totalProblems, type Objectives,
  type StatsByProfessor,
} from '@/utils/edit/stats';

/** Rule code of a problem that blames the pinned classes for an infeasible run */
const PIN_CONFLICT = 'FIX';

/**
 * The classes a pin-conflict problem names, through the Turmas rows it points
 * at. A class target's line is its `Data` index + 2 (`Data.csv_line`), and
 * /edit/context lists classes in that index order, so line − 2 is the
 * `ModelClass.id`. api/tests/test_fixed_classes.py holds both ends to it.
 */
function conflictingPins(problems: ApiProblem[] | null, pins: ReadonlySet<number>): number[] {
  const found = new Set<number>();
  for (const problem of problems ?? []) {
    if (problem.code !== PIN_CONFLICT) continue;
    for (const target of problem.targets) {
      if (target.sheet !== 'classes' || target.line === null) continue;
      const id = target.line - 2;
      if (pins.has(id)) found.add(id);
    }
  }
  return [...found];
}

const OBJECTIVE_ROWS: {
  label: string; key: keyof Objectives; better: 'up' | 'down'; digits: number;
}[] = [
  { label: 'Satisfação', key: 'wMean', better: 'up', digits: ROUNDING.decimals },
  { label: 'Equilíbrio da satisfação', key: 'wMin', better: 'up', digits: ROUNDING.decimals },
  { label: 'Fragmentação', key: 'nMean', better: 'down', digits: ROUNDING.decimals },
  { label: 'Fragmentação máxima', key: 'nMax', better: 'down', digits: ROUNDING.integerDecimals },
];

interface ProposalProps {
  model: EditModel;
  assign: string[];
  proposed: string[];
  aborted: boolean;
  current: { stats: StatsByProfessor; objectives: Objectives };
  onAccept: (changes: Move[]) => void;
  onDiscard: () => void;
}

function Proposal({
  model, assign, proposed, aborted, current, onAccept, onDiscard,
}: ProposalProps): JSX.Element {
  const changes: Move[] = useMemo(
    () => proposed.flatMap((to, cls) => (to !== assign[cls] ? [{ cls, from: assign[cls], to }] : [])),
    [proposed, assign],
  );
  const next = useMemo(() => {
    const stats = allStats(model, proposed);
    return { stats, objectives: objectives(model, stats) };
  }, [model, proposed]);
  const before = totalProblems(current.stats);
  const after = totalProblems(next.stats);

  return (
    <>
      <Dialog.Header>
        <Dialog.Title>Proposta de reotimização</Dialog.Title>
      </Dialog.Header>
      <Dialog.Body display="grid" gap="14px" fontSize={FONT_SIZE.sm}>
        {aborted && (
          <Note>
            A execução foi interrompida: esta é a melhor solução que o otimizador tinha até então.
          </Note>
        )}
        <Box display="grid" gap="4px">
          <Overline>Objetivos: atual → proposta</Overline>
          {OBJECTIVE_ROWS.map(({ label, key, better, digits }) => {
            const delta = objectiveDelta(next.objectives[key], current.objectives[key], digits, better);
            return (
              <Box key={key} display="flex" gap="8px" alignItems="baseline">
                <chakra.span color="fg.muted">{label}</chakra.span>
                <chakra.span ml="auto">{fmt(current.objectives[key], digits)} → </chakra.span>
                <chakra.b>{fmt(next.objectives[key], digits)}</chakra.b>
                <chakra.span
                  w="44px" fontSize={FONT_SIZE.xs} fontWeight="600" color={delta?.improved ? 'green.fg' : 'red.fg'}
                >
                  {delta?.text}
                </chakra.span>
              </Box>
            );
          })}
          {before !== after && (
            <Box display="flex" gap="8px" alignItems="baseline">
              <chakra.span color="fg.muted">Problemas</chakra.span>
              <chakra.span ml="auto">{before} → </chakra.span>
              <chakra.b>{after}</chakra.b>
              <chakra.span w="44px" />
            </Box>
          )}
        </Box>
        {changes.length ? (
          <Box display="grid" gap="4px">
            <Overline>
              {countLabel(changes.length, 'turma muda', 'turmas mudam')} de professor
            </Overline>
            <Box maxH="34vh" overflowY="auto" border="1px solid" borderColor="border" borderRadius="6px">
              {changes.map(({ cls, from, to }) => {
                const c = model.classes[cls];
                return (
                  <Box
                    key={cls} px="10px" py="6px" display="flex" gap="8px" alignItems="baseline"
                    borderBottom="1px solid" borderColor="border" _last={{ borderBottom: 0 }}
                  >
                    <b>{c.label}</b>
                    <chakra.span color="fg.muted">S{c.semester}</chakra.span>
                    <span>{from} <chakra.span color="fg.subtle">→</chakra.span> <b>{to}</b></span>
                    <chakra.span ml="auto" fontSize={FONT_SIZE.xs} color="fg.muted">
                      peso {c.weights[from] ?? 0} → <NewFigure>{c.weights[to] ?? 0}</NewFigure>
                    </chakra.span>
                  </Box>
                );
              })}
            </Box>
          </Box>
        ) : (
          <Note>O otimizador manteve todas as turmas como estão: não há nada a aceitar.</Note>
        )}
      </Dialog.Body>
      <Dialog.Footer>
        {changes.length ? (
          <>
            <Button variant="outline" onClick={onDiscard}>Descartar</Button>
            <Button colorPalette="blue" onClick={() => onAccept(changes)}>Aceitar</Button>
          </>
        ) : (
          <Button variant="outline" onClick={onDiscard}>Fechar</Button>
        )}
      </Dialog.Footer>
    </>
  );
}

interface ReoptimizeDialogProps {
  model: EditModel;
  reoptimization: ReoptimizationControls;
  /** The Editada assignment the run started from */
  assign: string[];
  pins: ReadonlySet<number>;
  current: { stats: StatsByProfessor; objectives: Objectives };
  onAccept: (changes: Move[]) => void;
  onUnpin: (cls: number) => void;
  /** Leaves the editor for the sheet a problem points at */
  onGoTo: (location: ErrorLocation) => void;
}

function pendingCommandOf(state: Extract<Reoptimization, { phase: 'running' }>): 'skip' | 'abort' | null {
  const { issued, progress } = state;
  return issued && (issued.command === 'abort' || issued.stageKey === progress?.stage_key)
    ? issued.command
    : null;
}

/**
 * Everything between "Reotimizar o resto" and the user's answer: the running
 * solve, its failure, and the proposal to accept or discard.
 */
export function ReoptimizeDialog({
  model, reoptimization, assign, pins, current, onAccept, onUnpin, onGoTo,
}: ReoptimizeDialogProps): JSX.Element {
  const { state, command, cancel, dismiss } = reoptimization;
  const running = state.phase === 'running';
  const conflicts = state.phase === 'failed' ? conflictingPins(state.problems, pins) : [];

  return (
    <Dialog.Root
      open={state.phase !== 'idle'} placement="center" scrollBehavior="inside" size="lg"
      closeOnEscape={!running} closeOnInteractOutside={false}
      onOpenChange={details => { if (!details.open && !running) dismiss(); }}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="bg.panel" borderRadius="xl">
            {state.phase === 'running' && (
              <>
                <Dialog.Header>
                  <Dialog.Title>Reotimizando o resto</Dialog.Title>
                </Dialog.Header>
                <Dialog.Body display="grid" gap="10px">
                  <Text fontSize={FONT_SIZE.sm} color="fg.muted">
                    As {countLabel(pins.size, 'turma fixada fica', 'turmas fixadas ficam')} com o professor de
                    agora; o otimizador reatribui as demais.
                  </Text>
                  <SolveProgressBar
                    progress={state.progress}
                    onSkip={() => command('skip')}
                    onAbort={() => command('abort')}
                    pendingCommand={pendingCommandOf(state)}
                  />
                </Dialog.Body>
                <Dialog.Footer>
                  <Button variant="outline" onClick={cancel}>Cancelar reotimização</Button>
                </Dialog.Footer>
              </>
            )}

            {state.phase === 'failed' && (
              <>
                <Dialog.Header>
                  <Dialog.Title>Não foi possível reotimizar o resto</Dialog.Title>
                </Dialog.Header>
                <Dialog.Body>
                  <ProblemBanner
                    title="O otimizador não produziu uma proposta"
                    error={state.message}
                    problems={state.problems}
                    onGoTo={onGoTo}
                  />
                  {conflicts.length > 0 && (
                    <Box display="grid" gap="6px" mt="2">
                      <Overline>Turmas fixadas em conflito</Overline>
                      {conflicts.map(id => {
                        const c = model.classes[id];
                        return (
                          <Box key={id} display="flex" gap="8px" alignItems="center" fontSize={FONT_SIZE.sm}>
                            <Pin size={13} aria-hidden />
                            <b>{c.label}</b>
                            <chakra.span color="fg.muted">S{c.semester} · {assign[id]}</chakra.span>
                            <Button size="xs" variant="outline" ml="auto" onClick={() => onUnpin(id)}>
                              Desafixar
                            </Button>
                          </Box>
                        );
                      })}
                    </Box>
                  )}
                </Dialog.Body>
                <Dialog.Footer>
                  <Button variant="outline" onClick={dismiss}>Fechar</Button>
                </Dialog.Footer>
              </>
            )}

            {state.phase === 'proposal' && (
              <Proposal
                model={model}
                assign={assign}
                proposed={state.assign}
                aborted={state.aborted}
                current={current}
                onAccept={onAccept}
                onDiscard={dismiss}
              />
            )}
            {!running && (
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" aria-label="Fechar" />
              </Dialog.CloseTrigger>
            )}
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
