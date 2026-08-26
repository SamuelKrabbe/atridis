import { useState, useRef, useEffect, type JSX, type ReactNode } from 'react';
import { Box, HStack, Text, IconButton, Icon } from '@chakra-ui/react';
import { XCircle, Copy, Check } from 'lucide-react';
import { toaster } from '@/components/ui/toaster-instance';

const COPIED_MS = 1600;

interface ErrorBannerProps {
  title: string;
  children: ReactNode;
  /** Plain text put on the clipboard by the header button. Omit to hide the button. */
  copyText?: string;
}

export function ErrorBanner({ title, children, copyText }: ErrorBannerProps): JSX.Element {
  const [copied, setCopied] = useState<boolean>(false);
  const copiedTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(copiedTimer.current), []);

  const handleCopy = async (): Promise<void> => {
    if (!copyText) return;
    try {
      // Unavailable outside a secure context, which is why the failure is surfaced
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
    } catch (e) {
      toaster.create({
        title: 'Could not copy to the clipboard',
        description: e instanceof Error ? e.message : String(e),
        type: 'error',
      });
    }
  };

  return (
    <Box
      my={4}
      border="1px solid"
      borderColor="red.300"
      borderRadius="md"
      overflow="hidden"
      role="alert"
      aria-live="assertive"
    >
      <HStack px={3} py={2} bg="red.subtle" borderBottom="1px solid" borderColor="red.200">
        <XCircle size={15} className="text-red-500 shrink-0" />
        <Text fontSize="xs" fontWeight="600" color="red.600" letterSpacing="tight">
          {title}
        </Text>
        {copyText && (
          <IconButton
            size="2xs"
            variant="ghost"
            colorPalette="red"
            ml="auto"
            aria-label={copied ? 'Copied' : 'Copy error text'}
            title={copied ? 'Copied' : 'Copy error text'}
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
