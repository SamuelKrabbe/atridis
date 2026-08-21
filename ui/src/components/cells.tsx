import { Box, HStack, Text } from '@chakra-ui/react';
import type { JSX, ReactNode } from 'react';

/**
 * Shared cell renderers for the data tables.
 *
 * Chips are reserved for values worth spotting in a scan — an exception, a flag. Identity
 * fields (aliases, codes, semesters) render as plain monospace text: when every cell is a
 * chip, none of them reads as emphasis, and the tinted fills cost the text its contrast.
 */

export function MonoCell({ children }: { children: ReactNode }): JSX.Element {
  return <Text as="span" fontFamily="mono" fontSize="sm">{children}</Text>;
}

export function MutedCell({ children }: { children: ReactNode }): JSX.Element {
  return <Text as="span" fontSize="sm" color="fg.muted">{children}</Text>;
}

export function DotCell({ color, label }: { color: string; label: string }): JSX.Element {
  return (
    <HStack gap={2} align="center">
      <Box w="7px" h="7px" borderRadius="full" bg={color} flexShrink={0} />
      <Text as="span" fontSize="sm">{label}</Text>
    </HStack>
  );
}

/** For the exceptions: a value that stands out from the column's usual emptiness. */
export function ChipCell({
  children,
  palette = 'green',
}: {
  children: ReactNode;
  palette?: string;
}): JSX.Element {
  return (
    <Text
      as="span"
      display="inline-block"
      fontFamily="mono"
      fontSize="xs"
      fontWeight="600"
      px={2}
      py={0.5}
      borderRadius="sm"
      borderWidth="1px"
      bg={`${palette}.subtle`}
      color={`${palette}.fg`}
      borderColor={`${palette}.muted`}
    >
      {children}
    </Text>
  );
}
