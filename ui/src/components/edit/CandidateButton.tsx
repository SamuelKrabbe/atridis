import type { JSX, ReactNode } from 'react';
import { chakra } from '@chakra-ui/react';
import { FOCUS_RING, FONT_SIZE } from '@/components/edit/style';
import type { Move } from '@/utils/edit/history';

interface CandidateButtonProps {
  /** Nome e linha do peso */
  head: ReactNode;
  /** Ação do botão, mostrada no hover e no foco: "Passar para PROF03" */
  apply: string;
  /** Efeitos da troca nos números, um fragmento cada */
  facts: ReactNode[];
  /** Violações que a troca criaria */
  issues?: ReactNode;
  /** Troca pré-visualizada enquanto o botão tem hover ou foco */
  move: Move;
  disabled?: boolean;
  onPreview: (move: Move | null) => void;
  onApply: (move: Move) => void;
}

/**
 * Uma resposta a "quem assume esta turma?" no painel de apoio: mostra o efeito em texto
 * e, durante hover ou foco, nos cards.
 */
export function CandidateButton({
  head, apply, facts, issues, move, disabled = false, onPreview, onApply,
}: CandidateButtonProps): JSX.Element {
  return (
    <chakra.button
      type="button"
      display="grid" gap="3px" w="100%" textAlign="left" px="14px" py="8px"
      borderLeft="3px solid transparent" fontSize={FONT_SIZE.sm} aria-disabled={disabled || undefined}
      css={{
        '&[aria-disabled]': { opacity: 0.6, cursor: 'not-allowed' },
        '& .apply': { opacity: 0 },
        '&:hover:not([aria-disabled]), &:focus-visible': {
          background: 'var(--chakra-colors-brand-subtle)',
          borderLeftColor: 'var(--chakra-colors-brand-solid)',
        },
        '&:hover:not([aria-disabled]) .apply, &:focus-visible .apply': { opacity: 1 },
      }}
      _focusVisible={{ ...FOCUS_RING, outline: 'none' }}
      onMouseEnter={() => { if (!disabled) onPreview(move); }}
      onMouseLeave={() => onPreview(null)}
      onFocus={() => { if (!disabled) onPreview(move); }}
      onBlur={() => onPreview(null)}
      onClick={() => { if (!disabled) onApply(move); }}
    >
      <chakra.span display="flex" gap="8px" alignItems="baseline">
        {head}
        <chakra.span
          className="apply" ml="auto" fontSize={FONT_SIZE.xs} color="brand.fg" fontWeight="600"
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
