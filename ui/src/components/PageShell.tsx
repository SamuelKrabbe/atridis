import { type ReactNode } from 'react';
import { Box, Heading, Text } from '@chakra-ui/react';

interface PageShellProps {
  title: string;
  description: string;
  children: ReactNode;
}

export function PageShell({ title, description, children }: PageShellProps) {
  return (
    <Box p={6} maxW="auto">
      <Box mb={5}>
        <Heading size="xl" className="font-serif" mb={1} letterSpacing="-0.03em">
          {title}
        </Heading>
        <Text fontSize="sm" color="fg.muted">{description}</Text>
      </Box>
      {children}
    </Box>
  );
}
