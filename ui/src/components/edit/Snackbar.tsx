import { useEffect, useState, type JSX } from 'react';
import { Box, chakra } from '@chakra-ui/react';
import { X } from 'lucide-react';
import { FOCUS_RING, FONT_SIZE } from '@/components/edit/style';
import type { ShownMessage } from '@/hooks/useSnackbar';

const DURATION_MS = 6000;

/** Bottom-center notice in inverted, high-contrast colors */
export function Snackbar({ message, onHide }: { message: ShownMessage | null; onHide: () => void }): JSX.Element {
  // The live region stays mounted, or screen readers miss what lands in it. Each
  // notice is keyed, so it starts unpaused with a fresh timer.
  return (
    <div role="status" aria-live="polite">
      {message && <Notice key={message.id} message={message} onHide={onHide} />}
    </div>
  );
}

function Notice({ message, onHide }: { message: ShownMessage; onHide: () => void }): JSX.Element {
  const [paused, setPaused] = useState<boolean>(false);

  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(onHide, DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [paused, onHide]);

  return (
    <Box
      position="fixed" left="50%" bottom="calc(18px + env(safe-area-inset-bottom, 0px))" zIndex={20}
      maxW="calc(100% - 32px)" display="flex" alignItems="center" gap="16px"
      bg="fg" color="bg.panel" borderRadius="8px" pl="14px" pr="6px" py="6px" fontSize={FONT_SIZE.sm}
      boxShadow="0 6px 24px rgba(0, 0, 0, 0.2)"
      transform="translateX(-50%)" animation="edit-snackbar-in 160ms ease-out"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
    >
      <chakra.span py="4px">{message.text}</chakra.span>
      <Box display="flex" alignItems="center" gap="4px" flexShrink={0}>
        {message.action && (
          <chakra.button
            type="button" px="10px" py="5px" borderRadius="5px" fontSize={FONT_SIZE.xs} fontWeight="700"
            textTransform="uppercase" letterSpacing="0.06em" color="inherit"
            _hover={{ bg: 'color-mix(in srgb, currentColor 14%, transparent)' }} _focusVisible={FOCUS_RING}
            onClick={() => {
              // Hidden first: the action may show a notice of its own.
              onHide();
              message.action?.onClick();
            }}
          >
            {message.action.label}
          </chakra.button>
        )}
        <chakra.button
          type="button" aria-label="Fechar aviso" display="inline-flex" p="6px" borderRadius="5px"
          ml={message.action ? '4px' : 0} borderLeft={message.action ? '1px solid' : undefined}
          borderColor="color-mix(in srgb, currentColor 30%, transparent)" color="inherit" opacity={0.75}
          _hover={{ opacity: 1 }} _focusVisible={FOCUS_RING} onClick={onHide}
        >
          <X size={14} aria-hidden />
        </chakra.button>
      </Box>
    </Box>
  );
}
