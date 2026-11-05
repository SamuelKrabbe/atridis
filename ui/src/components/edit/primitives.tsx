import type { JSX, ReactNode } from 'react';
import { Box, Button, Text, chakra, type ButtonProps, type TextProps } from '@chakra-ui/react';
import { FONT_SIZE, semesterColor } from '@/components/edit/style';
import type { Problem } from '@/utils/edit/stats';

/** A small uppercase caption over a group */
export function Overline({ children, ...rest }: TextProps): JSX.Element {
  return (
    <Text
      fontSize={FONT_SIZE.xs} textTransform="uppercase" letterSpacing="0.07em"
      color="fg.subtle" fontWeight="650" {...rest}
    >
      {children}
    </Text>
  );
}

/** A quiet label chip, such as a semester or a professor category */
export function Tag({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Box
      as="span" fontSize={FONT_SIZE.xs} px="6px" py="1px" borderRadius="4px" bg="bg.muted"
      color="fg.muted" whiteSpace="nowrap"
    >
      {children}
    </Box>
  );
}

/** A breached rule: its code, and what the numbers say */
export function IssueChip({ problem, who }: { problem: Problem; who?: string }): JSX.Element {
  return (
    <chakra.span
      display="inline-flex" gap="5px" alignItems="center" fontSize={FONT_SIZE.xs} px="7px" py="2px"
      borderRadius="4px" bg="red.subtle" color="red.fg" fontWeight="600"
    >
      <chakra.span fontFamily="mono">{problem.code}</chakra.span>
      {who ? `${who}: ${problem.text}` : problem.text}
    </chakra.span>
  );
}

/** The chips of a list of breaches, or nothing */
export function IssueChips({ problems, who }: { problems: Problem[]; who?: string }): JSX.Element | null {
  if (!problems.length) return null;
  return (
    // A span, not a div: candidate rows are buttons and may only hold phrasing content.
    <Box as="span" display="flex" flexWrap="wrap" gap="6px">
      {problems.map(problem => <IssueChip key={problem.key} problem={problem} who={who} />)}
    </Box>
  );
}

/** A paragraph of help or an empty state */
export function Note({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Box p="14px" fontSize={FONT_SIZE.sm} color="fg.muted" lineHeight="1.5">
      {children}
    </Box>
  );
}

/** Semester swatch in the colors of the load bars */
export function Swatch({ semester }: { semester: number }): JSX.Element {
  return (
    <Box
      as="i" display="inline-block" w="9px" h="9px" borderRadius="2px" mr="4px"
      verticalAlign="-1px" bg={semesterColor(semester)} aria-hidden
    />
  );
}

/** A small outlined action, the editor's `btn` */
export function ToolButton(props: ButtonProps): JSX.Element {
  return <Button size="sm" variant="outline" h="30px" px="11px" fontSize={FONT_SIZE.sm} {...props} />;
}

/** The sticky head of the support panel */
export function PanelHead({ title, children }: { title: ReactNode; children?: ReactNode }): JSX.Element {
  return (
    <Box
      position="sticky" top={0} zIndex={1} bg="bg.panel" p="14px" display="grid" gap="4px"
      borderBottom="1px solid" borderColor="border"
    >
      <Text as="h3" fontSize={FONT_SIZE.lg} fontWeight="650" display="flex" gap="8px" alignItems="center">
        {title}
      </Text>
      {children}
    </Box>
  );
}

/** A line under a panel's title */
export function Sub({ children }: { children: ReactNode }): JSX.Element {
  return <Text fontSize={FONT_SIZE.sm} color="fg.muted">{children}</Text>;
}

/** A group heading with the number of its items */
export function GroupLabel({ label, count }: { label: string; count: number }): JSX.Element {
  return (
    <Overline display="flex" justifyContent="space-between" px="14px" pt="12px" pb="4px">
      <span>{label}</span>
      <span>{count}</span>
    </Overline>
  );
}

/** The figure a row changes to, set apart from the one it changes from */
export function NewFigure({ children }: { children: ReactNode }): JSX.Element {
  return <chakra.span color="fg">{children}</chakra.span>;
}
