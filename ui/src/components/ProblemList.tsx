import type { JSX } from 'react';
import { Box, VStack, HStack, Text, Button, Icon, Badge } from '@chakra-ui/react';
import { ArrowRightToLine } from 'lucide-react';
import type { ApiProblem } from '@/types/solver';
import {
  toLocations,
  locationLabel,
  locationTitle,
  locationKey,
  type ErrorLocation,
} from '@/utils/errorLocation';

/** The location a jump is rendering, so the button that asked for it can wait. */
export type PendingJump = ErrorLocation | null;

interface ProblemListProps {
  problems: ApiProblem[];
  /** Omit to render the list without jump buttons. */
  onGoTo?: (location: ErrorLocation) => void;
  pendingJump?: PendingJump;
}

function JumpButtons({
  problem,
  onGoTo,
  pendingJump,
}: {
  problem: ApiProblem;
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
}): JSX.Element | null {
  const locations: ErrorLocation[] = toLocations(problem.targets);
  if (locations.length === 0) return null;

  return (
    <>
      {locations.map((location: ErrorLocation) => (
        <Button
          key={locationKey(location)}
          size="2xs"
          variant="outline"
          colorPalette="red"
          fontFamily="mono"
          flexShrink={0}
          loading={
            pendingJump !== null && locationKey(pendingJump) === locationKey(location)
          }
          title={locationTitle(location)}
          onClick={() => onGoTo(location)}
        >
          <Icon as={ArrowRightToLine} boxSize={3} />
          {locationLabel(location)}
        </Button>
      ))}
    </>
  );
}

/** Rule code, what is wrong, how to fix it, and a button per place to jump to. */
export function ProblemList({
  problems,
  onGoTo,
  pendingJump = null,
}: ProblemListProps): JSX.Element {
  return (
    <VStack align="stretch" gap={2.5}>
      {problems.map((problem: ApiProblem, i: number) => (
        <HStack key={`${problem.code}-${i}`} align="start" gap={2}>
          {problem.code ? (
            <Badge
              size="xs"
              colorPalette="red"
              variant="surface"
              fontFamily="mono"
              flexShrink={0}
            >
              {problem.code}
            </Badge>
          ) : (
            <Text fontSize="xs" color="red.500" fontWeight="bold" lineHeight="tall">
              •
            </Text>
          )}
          <Box flex="1">
            <Text fontSize="xs" color="fg.error" lineHeight="tall" fontFamily="mono">
              {problem.problem}
            </Text>
            {problem.fix && (
              <Text fontSize="xs" color="fg.muted" lineHeight="tall">
                {problem.fix}
              </Text>
            )}
          </Box>
          {onGoTo && (
            <JumpButtons problem={problem} onGoTo={onGoTo} pendingJump={pendingJump} />
          )}
        </HStack>
      ))}
    </VStack>
  );
}
