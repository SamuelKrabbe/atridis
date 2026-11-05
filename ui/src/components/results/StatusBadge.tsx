import { Badge, chakra } from '@chakra-ui/react';
import type { JSX } from 'react';
import { statusLabel } from '@/utils/statusLabels';

interface StatusBadgeProps {
  /** Status em inglês; o badge mostra o rótulo em pt-BR */
  status: string;
  colorPalette: string;
  variant: 'solid' | 'subtle';
  size: 'sm' | 'md';
}

/** Status de uma execução em maiúsculas, nos cabeçalhos de resultado e na comparação */
export function StatusBadge({ status, colorPalette, variant, size }: StatusBadgeProps): JSX.Element {
  return (
    <Badge size={size} colorPalette={colorPalette} variant={variant} fontFamily="mono"
      textTransform="uppercase">
      {/* Só maiúsculas deixam vazio o espaço das descendentes e o texto sobe; aparar até a
          altura das maiúsculas o centraliza. */}
      <chakra.span css={{ textBox: 'trim-both cap alphabetic' }}>
        {statusLabel(status)}
      </chakra.span>
    </Badge>
  );
}
