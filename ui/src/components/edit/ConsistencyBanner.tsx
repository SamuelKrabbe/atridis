import type { JSX } from 'react';
import { Box, Button, Text } from '@chakra-ui/react';
import { AlertTriangle } from 'lucide-react';
import { FONT_SIZE } from '@/components/edit/style';
import type { Discrepancy } from '@/utils/edit/consistency';

/** How many differences the banner spells out; the console has them all */
const SHOWN = 4;

interface ConsistencyBannerProps {
  discrepancies: Discrepancy[];
  /** The user read it: the banner goes away until the editor is opened again */
  onAcknowledge: () => void;
}

/** Warns that the editor's figures differ from the optimizer's for this solution */
export function ConsistencyBanner({
  discrepancies, onAcknowledge,
}: ConsistencyBannerProps): JSX.Element {
  const rest = discrepancies.length - SHOWN;
  return (
    <Box
      role="alert" display="flex" gap="12px" alignItems="flex-start" px="16px" py="10px"
      bg="red.subtle" color="red.fg" borderBottom="1px solid" borderColor="border"
      fontSize={FONT_SIZE.sm}
    >
      <Box mt="2px" flexShrink={0}><AlertTriangle size={16} aria-hidden /></Box>
      <Box flex="1" minW={0}>
        <Text fontWeight="650">
          Os números do editor divergem dos do otimizador para esta solução; confie no relatório
          da Avaliação.
        </Text>
        <Box as="ul" mt="4px" pl="16px" fontSize={FONT_SIZE.xs} listStyleType="disc">
          {discrepancies.slice(0, SHOWN).map(d => (
            <li key={`${d.what}|${d.editor}|${d.solver}`}>
              {d.what}: editor {d.editor}, otimizador {d.solver}
            </li>
          ))}
        </Box>
        {rest > 0 && (
          <Text mt="2px" fontSize={FONT_SIZE.xs}>
            E mais {rest} {rest === 1 ? 'diferença' : 'diferenças'}; a lista completa está no
            console do navegador.
          </Text>
        )}
      </Box>
      <Button size="xs" variant="outline" colorPalette="red" flexShrink={0} onClick={onAcknowledge}>
        Entendi
      </Button>
    </Box>
  );
}
