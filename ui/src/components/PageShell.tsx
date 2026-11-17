import { type JSX, type ReactNode } from 'react';
import { Box, Heading, HStack, Separator } from '@chakra-ui/react';

interface PageShellProps {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
  fill?: boolean;
}

export function PageShell({ title, children, actions, fill = false }: PageShellProps): JSX.Element {
  return (
    <Box p={6} maxW="1800px" {...(fill && { h: '100%', display: 'flex', flexDir: 'column' })}>
      <HStack justify="space-between" align="flex-start" mb={4} flexWrap="wrap" gap={4}>
        <Box>
          <Heading size="xl" className="font-serif" letterSpacing="-0.03em">
            {title}
          </Heading>
        </Box>
        <HStack gap={3}>
          {actions}
        </HStack>
      </HStack>

      <Separator mb={6} />

      <Box {...(fill && { flex: '1', minH: 0, display: 'flex', flexDir: 'column' })}>
        {children}
      </Box>
    </Box>
  );
}
