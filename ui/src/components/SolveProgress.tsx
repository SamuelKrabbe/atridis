import {
  Box, HStack, Text, Button, Icon, Spacer,
} from '@chakra-ui/react';
import { Pause, Play, SkipForward, Square } from 'lucide-react';
import { useEffect, useState, type JSX } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { LiveObjectiveLadder } from '@/components/results/ObjectiveLadder';
import { objectiveAt, objectiveColor } from '@/utils/progressBar';
import type { Content, SolvePause, SolveProgress } from '@/types/solver';
import { formatCountdown, type SolveCommand } from '@/utils/solveJob';

/** Lado do quadrado mais o espaçamento, em px */
const SQUARE_PITCH = 18;

const MIN_SQUARES = 8;

/** Passo da animação do tempo entre duas consultas ao servidor */
const TICK_MS = 100;

function isUnlimited(progress: SolveProgress): boolean {
  return progress.total_budget <= 0;
}

/** Tempo decorrido exibido, que avança pelo relógio do navegador entre consultas */
function useDrawnElapsed(progress: SolveProgress | null, frozen: boolean): number {
  const [drawn, setDrawn] = useState<number>(progress?.elapsed ?? 0);

  useEffect(() => {
    if (!progress || frozen) return;
    const base = progress.elapsed;
    const cap = isUnlimited(progress) ? Infinity : progress.total_budget;
    const from = performance.now();
    const id = setInterval(
      () => setDrawn(Math.min(cap, base + (performance.now() - from) / 1000)),
      TICK_MS
    );
    return () => clearInterval(id);
  }, [progress, frozen]);

  if (!progress) return 0;
  if (frozen) return progress.elapsed;
  // A consulta nova pode estar à frente do último tick, e a barra nunca anda para trás.
  return Math.max(drawn, progress.elapsed);
}

/**
 * Quantos quadrados cabem na largura medida: tela larga ganha mais quadrados, não
 * quadrados maiores.
 */
function useSquareCount(): [(node: HTMLDivElement | null) => void, number] {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState<number>(0);

  useEffect(() => {
    if (!node) return;
    const observer = new ResizeObserver(entries => {
      setWidth(entries[0].contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return [setNode, Math.max(MIN_SQUARES, Math.floor(width / SQUARE_PITCH))];
}

function Bar({ progress, elapsed }: { progress: SolveProgress; elapsed: number }): JSX.Element {
  const [ref, count] = useSquareCount();
  const endings: (number | null)[] = progress.stages.map(stage => stage.ended_at);
  const unlimited: boolean = isUnlimited(progress);
  const perSquare: number = progress.total_budget / count;

  return (
    <HStack ref={ref} gap="4px" align="stretch" w="100%">
      {Array.from({ length: count }, (_, index) => {
        // Ponto médio: nenhum quadrado fica meio preenchido nem dividido entre dois objetivos.
        const at = (index + 0.5) * perSquare;
        // Sem limite de tempo todo quadrado fica preenchido: a onda mostra que o otimizador
        // está vivo, não quanto falta.
        const filled = unlimited || at <= elapsed;
        const objective = unlimited ? progress.stage_index : objectiveAt(endings, at);

        return (
          <Box
            key={index}
            className={unlimited ? 'solve-square-wave' : 'solve-square'}
            style={{ animationDelay: `${index * (unlimited ? 70 : 15)}ms` }}
            flex="1 1 0"
            h="14px"
            borderRadius="2px"
            bg={filled ? objectiveColor(objective) : 'bg.muted'}
          />
        );
      })}
    </HStack>
  );
}

/** Segundos até a pausa encerrar a execução */
function useSecondsLeft(pause: SolvePause): number {
  const [now, setNow] = useState<number>(() => performance.now());
  const [from, setFrom] = useState<{ pause: SolvePause; at: number }>(
    () => ({ pause, at: performance.now() })
  );

  if (from.pause !== pause) setFrom({ pause, at: now });

  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 1000);
    return () => clearInterval(id);
  }, []);

  return pause.seconds_left - (now - from.at) / 1000;
}

function PauseNotice({ pause }: { pause: SolvePause }): JSX.Element {
  const secondsLeft: number = useSecondsLeft(pause);
  return (
    <Box mt={3} px={3} py={2} borderRadius="md" bg="bg.subtle" borderWidth="1px"
      borderColor="border">
      <Text fontSize="sm" fontWeight="600" mb={1} role="status">Otimização pausada</Text>
      <Text fontSize="sm" color="fg.muted">
        {pause.waiting_slot
          ? 'Outras execuções estão usando o otimizador; esta continua assim que ele ficar '
            + 'livre. Se não ficar a tempo, ela termina com a melhor solução até agora em '
          : 'Continue a otimização ou encerre com a melhor solução até agora. Se nada for '
            + 'feito, ela termina sozinha em '}
        <Text as="span" fontFamily="mono">{formatCountdown(secondsLeft)}</Text>.
      </Text>
    </Box>
  );
}


interface SolveProgressBarProps {
  /** `null` enquanto a execução espera na fila por uma vaga do otimizador */
  progress: SolveProgress | null;
  onSkip: () => void;
  onAbort: () => void;
  /** Omita para não oferecer pausa */
  onPause?: () => void;
  onResume?: () => void;
  /** Estado da pausa; `null` ou ausente enquanto a execução roda */
  pause?: SolvePause | null;
  /** Resultados globais da melhor solução da pausa, que dão o valor final de cada etapa */
  best?: Content | null;
  pendingCommand: SolveCommand | null;
}

export function SolveProgressBar({
  progress,
  onSkip,
  onAbort,
  onPause,
  onResume,
  pause = null,
  best = null,
  pendingCommand,
}: SolveProgressBarProps): JSX.Element {
  const paused: boolean = pause !== null;
  const elapsed = useDrawnElapsed(progress, paused);

  return (
    <Box
      position="sticky"
      bottom={4}
      zIndex={2}
      mb={5}
      px={4}
      py={3}
      borderWidth="1px"
      borderColor="border"
      borderRadius="md"
      bg="bg.panel"
      shadow="md"
    >
      {progress === null ? (
        <HStack gap={3} justify="space-between" flexWrap="wrap">
          <Text fontSize="sm" color="fg.muted" role="status">
            Na fila — aguardando o otimizador ficar livre.
          </Text>
          <Button
            size="sm"
            variant="outline"
            colorPalette="red"
            minH="44px"
            disabled={pendingCommand !== null}
            onClick={onAbort}
          >
            <Icon as={Square} boxSize={4} />
            {pendingCommand === 'abort' ? 'Interrompendo…' : 'Interromper execução'}
          </Button>
        </HStack>
      ) : (
        <>
          <Box maxH="46vh" overflowY="auto" mb={3}>
            <LiveObjectiveLadder progress={progress} paused={paused} best={best} />
          </Box>

          <HStack gap={2} mb={2} flexWrap="wrap">
            <Box
              w="10px"
              h="10px"
              borderRadius="2px"
              bg={objectiveColor(progress.stage_index)}
              flexShrink={0}
            />
            <Text fontSize="sm" fontFamily="mono" color="fg.muted" role="status">
              Objetivo {progress.stage_index + 1}/{progress.stages.length} ·{' '}
              {progress.stage_label}
            </Text>
            <Spacer />
            <Text fontSize="sm" fontFamily="mono" color="fg.muted">
              {isUnlimited(progress)
                ? `${Math.round(elapsed)}s · sem limite de tempo`
                : `${Math.round(elapsed)}s / ${Math.round(progress.total_budget)}s`}
            </Text>
          </HStack>

          <Bar progress={progress} elapsed={elapsed} />

          {pause && <PauseNotice pause={pause} />}

          <HStack
            mt={3}
            gap={2}
            justify="end"
            flexDirection={{ base: 'column', md: 'row' }}
            alignItems={{ base: 'stretch', md: 'center' }}
          >
            {paused ? (
              <Button
                size="sm"
                variant="outline"
                minH="44px"
                width={{ base: '100%', md: 'auto' }}
                disabled={pendingCommand !== null}
                onClick={onResume}
              >
                <Icon as={Play} boxSize={4} />
                {pendingCommand === 'resume' ? 'Continuando…' : 'Continuar'}
              </Button>
            ) : onPause && (
              <Button
                size="sm"
                variant="outline"
                minH="44px"
                width={{ base: '100%', md: 'auto' }}
                disabled={pendingCommand !== null}
                onClick={onPause}
              >
                <Icon as={Pause} boxSize={4} />
                {pendingCommand === 'pause' ? 'Pausando…' : 'Pausar'}
              </Button>
            )}
            {!paused && <Tooltip
              content="Nenhuma solução encontrada nesta etapa ainda"
              disabled={progress.solutions > 0}
            >
              {/* O hover fica na Box: botão desabilitado não dispara eventos de ponteiro,
                  e a dica que explica o bloqueio nunca abriria. */}
              <Box width={{ base: '100%', md: 'auto' }}>
                <Button
                  size="sm"
                  variant="outline"
                  minH="44px"
                  width="100%"
                  disabled={progress.solutions === 0 || pendingCommand !== null}
                  onClick={onSkip}
                >
                  <Icon as={SkipForward} boxSize={4} />
                  {pendingCommand === 'skip' ? 'Avançando…' : 'Avançar para a próxima etapa'}
                </Button>
              </Box>
            </Tooltip>}
            <Button
              size="sm"
              variant="outline"
              colorPalette="red"
              minH="44px"
              width={{ base: '100%', md: 'auto' }}
              disabled={pendingCommand !== null}
              onClick={onAbort}
            >
              <Icon as={Square} boxSize={4} />
              {paused
                ? pendingCommand === 'abort' ? 'Encerrando…' : 'Encerrar com a melhor solução'
                : pendingCommand === 'abort' ? 'Interrompendo…' : 'Interromper execução'}
            </Button>
          </HStack>
        </>
      )}
    </Box>
  );
}
