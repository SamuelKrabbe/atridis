import type { JSX } from 'react';
import { Text } from '@chakra-ui/react';
import { ErrorBanner } from '@/components/ErrorBanner';
import { ProblemList, type PendingJump } from '@/components/ProblemList';
import type { ApiProblem } from '@/types/solver';
import type { ErrorLocation } from '@/utils/errorLocation';

interface ProblemBannerProps {
  /** Headline for a run that failed with problems but no message of its own. */
  title: string;
  /** The failure's own one-line summary, if it has one. Becomes the headline. */
  error?: string | null;
  problems?: ApiProblem[] | null;
  onGoTo?: (location: ErrorLocation) => void;
  pendingJump?: PendingJump;
}

/**
 * The single place a failure is reported. A failure carrying problems used to appear three
 * times over -- as a toast, as a list, and again as the raw joined message -- so the message
 * is the banner's headline and the problems are its body, and neither repeats the other.
 */
export function ProblemBanner({
  title,
  error = null,
  problems = null,
  onGoTo,
  pendingJump = null,
}: ProblemBannerProps): JSX.Element | null {
  const hasProblems: boolean = !!problems && problems.length > 0;
  if (!hasProblems && !error) return null;

  const copyText: string = [error, ...(problems ?? []).map(p => p.message)]
    .filter(Boolean)
    .join('\n');

  return (
    <ErrorBanner title={error || title} copyText={copyText}>
      {hasProblems ? (
        <ProblemList problems={problems!} onGoTo={onGoTo} pendingJump={pendingJump} />
      ) : (
        <Text
          fontFamily="mono"
          fontSize="xs"
          color="fg.error"
          whiteSpace="pre-wrap"
          wordBreak="break-word"
        >
          {error}
        </Text>
      )}
    </ErrorBanner>
  );
}
