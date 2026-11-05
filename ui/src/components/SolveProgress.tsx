import {
  Box, HStack, Text, Button, Icon, Spacer,
} from '@chakra-ui/react';
import { SkipForward, Square } from 'lucide-react';
import { useEffect, useState, type JSX } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { LiveObjectiveLadder } from '@/components/results/ObjectiveLadder';
import { objectiveAt, objectiveColor } from '@/utils/progressBar';
import type { SolveProgress } from '@/types/solver';

/** Lado do quadrado mais o espaçamento, em px */
const SQUARE_PITCH = 18;

const MIN_SQUARES = 8;

/** Passo da animação do tempo entre duas consultas ao servidor */
const TICK_MS = 100;

function isUnlimited(progress: SolveProgress): boolean {
  return progress.total_budget <= 0;
}

/**
 * Tempo decorrido exibido, que avança pelo relógio do navegador entre consultas. A base é
 * sempre o tempo do servidor; do navegador vem só o delta, pois os relógios não coincidem.
 */
function useDrawnElapsed(progress: SolveProgress | null): number {
  const [drawn, setDrawn] = useState<number>(progress?.elapsed ?? 0);

  useEffect(() => {
    if (!progress) return;
    const base = progress.elapsed;
    const cap = isUnlimited(progress) ? Infinity : progress.total_budget;
    const from = performance.now();
    const id = setInterval(
      () => setDrawn(Math.min(cap, base + (performance.now() - from) / 1000)),
      TICK_MS
    );
    return () => clearInterval(id);
  }, [progress]);

  if (!progress) return 0;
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

interface SolveProgressBarProps {
  /** `null` enquanto a execução espera na fila por uma vaga do otimizador */
  progress: SolveProgress | null;
  onSkip: () => void;
  onAbort: () => void;
  pendingCommand: 'skip' | 'abort' | null;
}

export function SolveProgressBar({
  progress,
  onSkip,
  onAbort,
  pendingCommand,
}: SolveProgressBarProps): JSX.Element {
  const elapsed = useDrawnElapsed(progress);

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
        <Text fontSize="sm" color="fg.muted">
          Na fila — aguardando o otimizador ficar livre.
        </Text>
      ) : (
        <>
          <Box maxH="46vh" overflowY="auto" mb={3}>
            <LiveObjectiveLadder progress={progress} />
          </Box>

          <HStack gap={2} mb={2} flexWrap="wrap">
            <Box
              w="10px"
              h="10px"
              borderRadius="2px"
              bg={objectiveColor(progress.stage_index)}
              flexShrink={0}
            />
            <Text fontSize="sm" fontFamily="mono" color="fg.muted">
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

          <HStack
            mt={3}
            gap={2}
            justify="end"
            flexDirection={{ base: 'column', md: 'row' }}
            alignItems={{ base: 'stretch', md: 'center' }}
          >
            <Tooltip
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
            </Tooltip>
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
              {pendingCommand === 'abort' ? 'Interrompendo…' : 'Interromper execução'}
            </Button>
          </HStack>
        </>
      )}
    </Box>
  );
}
