import type { JSX } from 'react';
import { Box, HStack, VStack, Text, Icon } from '@chakra-ui/react';
import { AlertTriangle, Info } from 'lucide-react';
import type { ReadinessIssue } from '@/utils/dataReadiness';

type DataReadinessNoticeProps = {
  issues: ReadinessIssue[];
  /** What the run would be, e.g. "a otimização" — used in the banner title */
  action: string;
};

/** Lists what the dataset lacks, or renders nothing when it lacks nothing */
export function DataReadinessNotice({
  issues,
  action,
}: DataReadinessNoticeProps): JSX.Element | null {
  if (issues.length === 0) return null;

  const blocking: ReadinessIssue[] = issues.filter(i => i.blocking);
  const isBlocking: boolean = blocking.length > 0;

  const palette: string = isBlocking ? 'orange' : 'blue';
  const title: string = isBlocking
    ? `Faltam dados de entrada — ${action} ainda não pode ser executada`
    : `Faltam dados de entrada opcionais`;

  return (
    <Box
      my={4}
      border="1px solid"
      borderColor={`${palette}.300`}
      borderRadius="md"
      overflow="hidden"
      role="status"
      aria-live="polite"
    >
      <HStack
        px={3}
        py={2}
        bg={`${palette}.subtle`}
        borderBottom="1px solid"
        borderColor={`${palette}.200`}
      >
        <Icon
          as={isBlocking ? AlertTriangle : Info}
          boxSize={4}
          color={`${palette}.600`}
          flexShrink={0}
        />
        <Text fontSize="xs" fontWeight="600" color={`${palette}.600`} letterSpacing="tight">
          {title}
        </Text>
      </HStack>
      <Box p={3} bg="bg.panel">
        <VStack align="stretch" gap={2}>
          {issues.map((issue: ReadinessIssue, i: number) => (
            <HStack key={i} align="start" gap={2}>
              <Text
                fontSize="xs"
                fontFamily="mono"
                fontWeight="600"
                color={issue.blocking ? `${palette}.600` : 'fg.muted'}
                minW="90px"
              >
                {issue.tab}
              </Text>
              <Text fontSize="xs" color="fg.muted" flex="1" lineHeight="tall">
                {issue.message}
              </Text>
            </HStack>
          ))}
        </VStack>
        <Text fontSize="xs" color="fg.muted" mt={3}>
          Preencha os dados nas abas listadas acima, ou carregue todos de uma vez com
          Importar tudo, no topo da página.
        </Text>
      </Box>
    </Box>
  );
}
