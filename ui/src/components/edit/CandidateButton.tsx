import type { JSX, ReactNode } from 'react';
import { chakra } from '@chakra-ui/react';
import { FOCUS_RING, FONT_SIZE } from '@/components/edit/style';
import type { Move } from '@/utils/edit/history';

interface CandidateButtonProps {
  /** The name and the weight line */
  head: ReactNode;
  /** What the button does, shown on hover and focus: "Passar para PROF03" */
  apply: string;
  /** What the move does to the figures, one fragment each */
  facts: ReactNode[];
  /** Breaches the move would create */
  issues?: ReactNode;
  /** The move shown as a preview while the button is hovered or focused */
  move: Move;
  disabled?: boolean;
  onPreview: (move: Move | null) => void;
  onApply: (move: Move) => void;
}

/**
 * One way out of the support panel's question, "who takes this class": its
 * effect in text, and in the cards behind it while the pointer or focus rests
 * here.
 */
export function CandidateButton({
  head, apply, facts, issues, move, disabled = false, onPreview, onApply,
}: CandidateButtonProps): JSX.Element {
  return (
    <chakra.button
      type="button"
      display="grid" gap="3px" w="100%" textAlign="left" px="14px" py="8px"
      borderLeft="3px solid transparent" fontSize={FONT_SIZE.sm} disabled={disabled}
      cursor={disabled ? 'default' : 'pointer'}
      css={{
        '& .apply': { opacity: 0 },
        '&:hover:not(:disabled), &:focus-visible': {
          background: 'var(--chakra-colors-blue-subtle)',
          borderLeftColor: 'var(--chakra-colors-blue-solid)',
        },
        '&:hover:not(:disabled) .apply, &:focus-visible .apply': { opacity: 1 },
      }}
      _focusVisible={{ ...FOCUS_RING, outline: 'none' }}
      onMouseEnter={() => { if (!disabled) onPreview(move); }}
      onMouseLeave={() => onPreview(null)}
      onFocus={() => { if (!disabled) onPreview(move); }}
      onBlur={() => onPreview(null)}
      onClick={() => onApply(move)}
    >
      <chakra.span display="flex" gap="8px" alignItems="baseline">
        {head}
        <chakra.span
          className="apply" ml="auto" fontSize={FONT_SIZE.xs} color="blue.fg" fontWeight="600"
        >
          {apply}
        </chakra.span>
      </chakra.span>
      <chakra.span display="flex" gap="10px" flexWrap="wrap" fontSize={FONT_SIZE.xs} color="fg.muted">
        {facts.map((fact, index) => <span key={index}>{fact}</span>)}
      </chakra.span>
      {issues}
    </chakra.button>
  );
}
