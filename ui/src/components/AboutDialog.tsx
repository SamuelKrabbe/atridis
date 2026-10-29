import type { JSX, ReactNode } from 'react';
import {
  Avatar, Box, Button, CloseButton, Dialog, HStack, IconButton, Link, Portal, Stack, Text,
} from '@chakra-ui/react';
import { Info } from 'lucide-react';
import { Tooltip } from '@/components/ui/tooltip';

// Same names as the result tables, so the dialog teaches the words the reports use.
const OBJECTIVES: { name: string; detail: string }[] = [
  {
    name: 'Satisfação global',
    detail: 'o quanto as turmas atribuídas atendem às preferências dos professores, em média',
  },
  { name: 'Equilíbrio da satisfação', detail: 'a satisfação do professor menos atendido' },
  {
    name: 'Fragmentação global',
    detail: 'o número médio de disciplinas distintas por professor, sem contar as turmas pré-atribuídas nem as de PDS',
  },
  {
    name: 'Equilíbrio da fragmentação',
    detail: 'o maior número de disciplinas distintas atribuídas a um professor, sem contar as turmas pré-atribuídas nem as de PDS',
  },
];

interface Person {
  name: string;
  /** Short form for the avatar initials, without academic titles */
  initialsOf: string;
  role: string;
  email: string;
}

const PEOPLE: Person[] = [
  {
    name: 'Samuel de Oliveira Krabbe',
    initialsOf: 'Samuel Krabbe',
    role: 'Autor',
    email: 'samuel.krabbe@ufms.br',
  },
  {
    name: 'Profa. Dra. Nahri Balesdent Moreano',
    initialsOf: 'Nahri Moreano',
    role: 'Orientadora',
    email: 'nahri.moreano@ufms.br',
  },
];

function SectionLabel({ children }: { children: ReactNode }): JSX.Element {
  return (
    <Text
      fontSize="10px" fontFamily="mono" textTransform="uppercase"
      letterSpacing="widest" color="fg.muted" mb={2.5}
    >
      {children}
    </Text>
  );
}

/** The header's info button and the dialog behind it, about the system and its authors */
export function AboutDialog(): JSX.Element {
  return (
    <Dialog.Root placement="center" scrollBehavior="inside">
      <Tooltip content="Sobre o Atridis" contentProps={{ fontSize: 'xs' }}>
        <Dialog.Trigger asChild>
          <IconButton aria-label="Sobre o Atridis" size="sm" variant="ghost">
            <Info />
          </IconButton>
        </Dialog.Trigger>
      </Tooltip>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content maxW="560px" bg="bg.panel" borderRadius="xl">
            <Dialog.Header px={6} pt={6} pb={4}>
              <HStack gap={4}>
                {/* The icon carries its own transparent margin, which the tile
                    turns into padding instead of a ragged left edge. */}
                <Box
                  flexShrink={0} w="56px" h="56px" borderRadius="xl" bg="bg.muted"
                  display="flex" alignItems="center" justifyContent="center"
                >
                  <img src="/favicon.svg" alt="" width="52" height="52" />
                </Box>
                <Box>
                  <Dialog.Title fontSize="xl" fontWeight="700" letterSpacing="-0.01em">
                    Atridis
                  </Dialog.Title>
                  <Text fontSize="sm" color="fg.muted">Atribuição de Disciplinas</Text>
                </Box>
              </HStack>
              <Dialog.CloseTrigger asChild position="absolute" top={4} insetEnd={4}>
                <CloseButton size="sm" />
              </Dialog.CloseTrigger>
            </Dialog.Header>

            <Dialog.Body px={6} pb={2}>
              <Stack gap={6}>
                <Text fontSize="sm" lineHeight="1.65">
                  O Atridis distribui entre os professores da Faculdade de Computação (FACOM)
                  da UFMS as turmas das disciplinas ofertadas no ano. A partir das planilhas de
                  professores, disciplinas, turmas, preferências e elegibilidade, gera uma
                  distribuição que respeita os limites de carga horária, de desbalanceamento
                  entre semestres e de repetição de disciplinas, e permite avaliar e comparar
                  distribuições elaboradas fora do sistema.
                </Text>

                <Box>
                  <SectionLabel>Objetivos, em ordem de prioridade</SectionLabel>
                  <Stack as="ol" gap={2.5} listStyleType="none">
                    {OBJECTIVES.map((objective, index) => (
                      <HStack as="li" key={objective.name} gap={3} align="start">
                        <Box
                          flexShrink={0} w={5} h={5} mt="1px" borderRadius="full"
                          bg="purple.subtle" color="purple.600"
                          display="flex" alignItems="center" justifyContent="center"
                          fontSize="11px" fontWeight="700" lineHeight="1"
                        >
                          {index + 1}
                        </Box>
                        <Text fontSize="sm" lineHeight="1.5">
                          <Text as="span" fontWeight="600">{objective.name}:</Text>{' '}
                          <Text as="span" color="fg.muted">{objective.detail}</Text>
                        </Text>
                      </HStack>
                    ))}
                  </Stack>
                  <Text fontSize="xs" color="fg.muted" mt={3}>
                    Otimizados com o resolvedor CP-SAT, da biblioteca Google OR-Tools.
                  </Text>
                </Box>

                <Box>
                  <SectionLabel>Equipe</SectionLabel>
                  <Stack gap={3}>
                    {PEOPLE.map(person => (
                      <HStack key={person.name} gap={3}>
                        <Avatar.Root size="sm" colorPalette="blue" variant="subtle">
                          <Avatar.Fallback name={person.initialsOf} />
                        </Avatar.Root>
                        <Box minW={0}>
                          <Text fontSize="sm" fontWeight="600">{person.name}</Text>
                          <Text fontSize="xs" color="fg.muted">
                            {person.role}
                            {' · '}
                            <Link href={`mailto:${person.email}`} color="blue.600">
                              {person.email}
                            </Link>
                          </Text>
                        </Box>
                      </HStack>
                    ))}
                  </Stack>
                </Box>

                <Box>
                  <SectionLabel>Origem</SectionLabel>
                  <Text fontSize="sm" lineHeight="1.65">
                    Desenvolvido como Trabalho de Conclusão de Curso de Ciência da Computação
                    na Faculdade de Computação da Universidade Federal de Mato Grosso do Sul, em
                    Campo Grande, em 2026:{' '}
                    <Text as="span" fontStyle="italic">
                      Uma Abordagem Baseada em CP-SAT para o Problema da Distribuição de
                      Disciplinas entre Professores
                    </Text>
                    .
                  </Text>
                </Box>
              </Stack>
            </Dialog.Body>

            <Dialog.Footer px={6} pt={4} pb={6}>
              <Dialog.ActionTrigger asChild>
                <Button size="sm" variant="outline">Fechar</Button>
              </Dialog.ActionTrigger>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
