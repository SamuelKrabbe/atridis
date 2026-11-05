import { Badge, chakra } from '@chakra-ui/react';
import type { JSX } from 'react';
import { statusLabel } from '@/utils/statusLabels';

interface StatusBadgeProps {
  /** The English status value; the badge shows its pt-BR label */
  status: string;
  colorPalette: string;
  variant: 'solid' | 'subtle';
  size: 'sm' | 'md';
}

/** A run's status in capitals, as the result headers and the comparison table show it */
export function StatusBadge({ status, colorPalette, variant, size }: StatusBadgeProps): JSX.Element {
  return (
    <Badge size={size} colorPalette={colorPalette} variant={variant} fontFamily="mono"
      textTransform="uppercase">
      {/* All capitals leave the descender room empty, so the text would sit
          high; trimming to the cap height centers the capitals themselves. */}
      <chakra.span css={{ textBox: 'trim-both cap alphabetic' }}>
        {statusLabel(status)}
      </chakra.span>
    </Badge>
  );
}
