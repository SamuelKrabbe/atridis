import type { JSX, ReactNode, Ref } from 'react';
import { Box, Button, Text, chakra, type ButtonProps, type TextProps } from '@chakra-ui/react';
import { FONT_SIZE, semesterColor } from '@/components/edit/style';
import type { Problem } from '@/utils/edit/stats';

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

export function IssueChip({ problem, who }: { problem: Problem; who?: string }): JSX.Element {
  return (
    <chakra.span
      display="inline-flex" gap="5px" alignItems="center" fontSize={FONT_SIZE.xs} px="7px" py="2px"
      borderRadius="4px" bg="red.subtle" color="red.fg" fontWeight="600" title={`Regra ${problem.code}`}
    >
      {who ? `${who}: ${problem.text}` : problem.text}
    </chakra.span>
  );
}

export function IssueChips({ problems, who }: { problems: Problem[]; who?: string }): JSX.Element | null {
  if (!problems.length) return null;
  return (
    // `span`, não `div`: as linhas de candidatos são botões e só aceitam conteúdo inline.
    <Box as="span" display="flex" flexWrap="wrap" gap="6px">
      {problems.map(problem => <IssueChip key={problem.key} problem={problem} who={who} />)}
    </Box>
  );
}

export function Note({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Box p="14px" fontSize={FONT_SIZE.sm} color="fg.muted" lineHeight="1.5">
      {children}
    </Box>
  );
}

export function Swatch({ semester }: { semester: number }): JSX.Element {
  return (
    <Box
      as="i" display="inline-block" w="9px" h="9px" borderRadius="2px" mr="4px"
      verticalAlign="-1px" bg={semesterColor(semester)} aria-hidden
    />
  );
}

export function ToolButton(props: ButtonProps): JSX.Element {
  return <Button size="sm" variant="outline" h="30px" px="11px" fontSize={FONT_SIZE.sm} {...props} />;
}

export function PanelHead({ title, headingRef, children }: {
  title: ReactNode;
  /** Para devolver o foco ao painel quando o botão que o tinha some */
  headingRef?: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}): JSX.Element {
  return (
    <Box
      position="sticky" top={0} zIndex={1} bg="bg.panel" p="14px" display="grid" gap="4px"
      borderBottom="1px solid" borderColor="border"
    >
      <Text
        as="h3" ref={headingRef} tabIndex={-1} fontSize={FONT_SIZE.lg} fontWeight="650"
        display="flex" gap="8px" alignItems="center" outline="none"
      >
        {title}
      </Text>
      {children}
    </Box>
  );
}

export function Sub({ children }: { children: ReactNode }): JSX.Element {
  return <Text fontSize={FONT_SIZE.sm} color="fg.muted">{children}</Text>;
}

export function GroupLabel({ label, count }: { label: string; count: number }): JSX.Element {
  return (
    <Overline display="flex" justifyContent="space-between" px="14px" pt="12px" pb="4px">
      <span>{label}</span>
      <span>{count}</span>
    </Overline>
  );
}

export function NewFigure({ children }: { children: ReactNode }): JSX.Element {
  return <chakra.span color="fg">{children}</chakra.span>;
}
