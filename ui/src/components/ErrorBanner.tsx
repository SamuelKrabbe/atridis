import { useState, useRef, useEffect, type JSX, type ReactNode } from 'react';
import { Box, HStack, Text, IconButton, Icon } from '@chakra-ui/react';
import { XCircle, Copy, Check } from 'lucide-react';
import { toaster } from '@/components/ui/toaster-instance';

const COPIED_MS = 1600;

interface ErrorBannerProps {
  title: string;
  children: ReactNode;
  /** Texto que o botão do cabeçalho copia; omita para esconder o botão */
  copyText?: string;
}

export function ErrorBanner({ title, children, copyText }: ErrorBannerProps): JSX.Element {
  const [copied, setCopied] = useState<boolean>(false);
  const copiedTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const handleCopy = async (): Promise<void> => {
    if (!copyText) return;
    try {
      // `navigator.clipboard` não existe fora de contexto seguro
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
    } catch (e) {
      toaster.create({
        title: 'Não foi possível copiar para a área de transferência',
        description: e instanceof Error ? e.message : String(e),
        type: 'error',
      });
    }
  };

  return (
    <Box
      my={4}
      border="1px solid"
      borderColor="red.muted"
      borderRadius="md"
      overflow="hidden"
      role="alert"
      aria-live="assertive"
    >
      <HStack px={3} py={2} bg="red.subtle" borderBottom="1px solid" borderColor="red.subtle">
        <Icon as={XCircle} boxSize="15px" color="red.fg" flexShrink={0} />
        <Text fontSize="xs" fontWeight="600" color="red.fg" letterSpacing="tight">
          {title}
        </Text>
        {copyText && (
          <IconButton
            size="2xs"
            variant="ghost"
            colorPalette="red"
            ml="auto"
            aria-label={copied ? 'Copiado' : 'Copiar texto do erro'}
            title={copied ? 'Copiado' : 'Copiar texto do erro'}
            onClick={handleCopy}
          >
            <Icon as={copied ? Check : Copy} boxSize={3.5} />
          </IconButton>
        )}
      </HStack>
      <Box p={3} bg="bg.panel">
        {children}
      </Box>
    </Box>
  );
}
