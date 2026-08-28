import {
  Box, HStack, Text, Button, Icon, useBreakpointValue,
} from '@chakra-ui/react';
import { SkipForward, Square } from 'lucide-react';
import { useEffect, useState, type JSX } from 'react';
import { Tooltip } from '@/components/ui/tooltip';
import { squareColor, squaresPerStage } from '@/utils/progressBar';
import type { SolveProgress } from '@/types/solver';

/** Squares in the bar, by viewport. Tablets get a shorter bar, not a cramped one. */
const SQUARES: Record<string, number> = { base: 8, md: 12, lg: 20 };

/** Square plus its gap, in px. Sets the bar's cap, not the squares themselves. */
const SQUARE_PITCH = 22;

/** How often the drawn time advances between polls. */
const TICK_MS = 100;

/**
 * The elapsed seconds to draw, advanced between polls by this browser's clock.
 *
 * Only the delta since the poll landed is borrowed from it: the server clock
 * and this one never agree, so the reported elapsed stays the baseline.
 */
function useDrawnElapsed(progress: SolveProgress | null): number {
  const [drawn, setDrawn] = useState<number>(progress?.elapsed ?? 0);

  useEffect(() => {
    if (!progress) return;
    const base = progress.elapsed;
    const cap = progress.total_budget;
    const from = performance.now();
    const id = setInterval(
      () => setDrawn(Math.min(cap, base + (performance.now() - from) / 1000)),
      TICK_MS
    );
    return () => clearInterval(id);
  }, [progress]);

  if (!progress) return 0;
  // A fresh poll can report more than the last tick drew, and the bar must
  // never step backwards
  return Math.max(drawn, progress.elapsed);
}

function Bar({
  progress,
  filledFraction,
}: {
  progress: SolveProgress;
  filledFraction: number;
}): JSX.Element {
  // ssr:false, or the first paint draws the "base" count and the bar visibly
  // jumps from 8 squares to 20 a frame later
  const count = useBreakpointValue(SQUARES, { ssr: false }) ?? SQUARES.lg;
  const perStage = squaresPerStage(progress.stages.map(s => s.share), count);
  const filled = Math.round(filledFraction * count);
  // Where each block starts in the single left-to-right run of squares, which
  // is what makes one hue ramp span the whole bar rather than restart per block
  const starts = perStage.map(
    (_, index) => perStage.slice(0, index).reduce((sum, n) => sum + n, 0)
  );

  return (
    // Capped so the squares stay square on a wide screen instead of stretching
    // into bars; below the cap they shrink with the viewport
    <HStack gap={2} align="stretch" maxW={`${count * SQUARE_PITCH}px`}>
      {progress.stages.map((stage, stageIndex) => {
        const squares = perStage[stageIndex];
        const start = starts[stageIndex];
        const active = stageIndex === progress.stage_index;
        const done = !['PENDING', 'RUNNING'].includes(stage.status);

        return (
          <Box key={stage.key} flex={`${squares} 1 0`} title={stage.label}>
            <HStack gap={1} align="stretch">
              {Array.from({ length: squares }, (_, offset) => {
                const index = start + offset;
                return (
                  <Box
                    key={index}
                    className="solve-square"
                    style={{ animationDelay: `${index * 25}ms` }}
                    flex="1 1 0"
                    minW="6px"
                    h="14px"
                    borderRadius="2px"
                    bg={index < filled ? squareColor(index, count) : 'bg.muted'}
                    borderWidth={active ? '1px' : 0}
                    borderColor="border.emphasized"
                  />
                );
              })}
            </HStack>
            {/* Two channels: the squares carry time, this mark carries which
                objective is done. They drift apart, and the drift is the point */}
            <Box
              mt={1}
              h="2px"
              borderRadius="1px"
              bg={done ? 'green.500' : active ? 'border.emphasized' : 'transparent'}
            />
          </Box>
        );
      })}
    </HStack>
  );
}

interface SolveProgressBarProps {
  /** Null while the job is queued, before a solver slot comes free. */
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

  if (!progress) {
    return (
      <Box
        mb={5}
        px={4}
        py={3}
        borderWidth="1px"
        borderColor="border"
        borderRadius="md"
        bg="bg.subtle"
      >
        <Text fontSize="sm" color="fg.muted">
          Queued — waiting for a solver slot.
        </Text>
      </Box>
    );
  }

  const total = progress.total_budget;
  const filledFraction = total > 0 ? Math.min(1, elapsed / total) : 0;

  return (
    <Box mb={5}>
      <HStack
        justify="space-between"
        align={{ base: 'start', md: 'center' }}
        flexDirection={{ base: 'column', md: 'row' }}
        gap={{ base: 1, md: 3 }}
        mb={2}
      >
        <Text fontSize="sm" fontFamily="mono" color="fg.muted">
          Objective {progress.stage_index + 1}/{progress.stages.length} ·{' '}
          {progress.stage_label}
        </Text>
        <Text fontSize="sm" fontFamily="mono" color="fg.muted">
          {Math.round(elapsed)}s / {Math.round(total)}s
        </Text>
      </HStack>

      <Bar progress={progress} filledFraction={filledFraction} />

      <HStack
        mt={3}
        gap={2}
        flexDirection={{ base: 'column', md: 'row' }}
        alignItems={{ base: 'stretch', md: 'center' }}
      >
        <Tooltip
          content="No solution found in this objective yet"
          disabled={progress.solutions > 0}
        >
          {/* The Box takes the hover: a disabled button fires no pointer
              events, so the tooltip explaining the disable would never open */}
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
              {pendingCommand === 'skip' ? 'Skipping…' : 'Skip to next objective'}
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
          {pendingCommand === 'abort' ? 'Aborting…' : 'Abort run'}
        </Button>
      </HStack>
    </Box>
  );
}
