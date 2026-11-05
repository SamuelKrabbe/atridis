import type { JSX } from 'react';
import { Text } from '@chakra-ui/react';
import { ErrorBanner } from '@/components/ErrorBanner';
import { ProblemList, type PendingJump } from '@/components/ProblemList';
import type { ApiProblem } from '@/types/solver';
import type { ErrorLocation } from '@/utils/errorLocation';

interface ProblemBannerProps {
  /** Título para a falha que traz problemas mas nenhuma mensagem */
  title: string;
  /** Resumo da falha em uma linha; quando existe, vira o título */
  error?: string | null;
  problems?: ApiProblem[] | null;
  onGoTo?: (location: ErrorLocation) => void;
  pendingJump?: PendingJump;
}

/** Único lugar que mostra uma falha: mensagem no título, problemas no corpo */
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
