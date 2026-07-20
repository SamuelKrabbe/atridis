import { type JSX, type ReactNode } from 'react';
import { Box, Heading, Text, HStack, Separator } from '@chakra-ui/react';

interface PageShellProps {
  title: string;
  description: string;
  children: ReactNode;
  actions?: ReactNode;
}

export function PageShell({ title, description, children, actions }: PageShellProps): JSX.Element {
  return (
    <Box p={6} maxW="1800px">
      {/* Page Header Bar */}
      <HStack justify="space-between" align="flex-start" mb={4} flexWrap="wrap" gap={4}>
        <Box>
          <Heading size="xl" className="font-serif" mb={1} letterSpacing="-0.03em">
            {title}
          </Heading>
          <Text fontSize="sm" color="fg.muted">
            {description}
          </Text>
        </Box>
        <HStack gap={3}>
          {actions}
        </HStack>
      </HStack>

      <Separator mb={6} />

      {/* Main Content Workspace */}
      <Box>{children}</Box>
    </Box>
  );
}
