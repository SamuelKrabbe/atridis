import { memo, type JSX } from 'react';
import { Box, IconButton, Text, VisuallyHidden, chakra } from '@chakra-ui/react';
import { ArrowRight, Lock, Pin, X } from 'lucide-react';
import { LoadBar } from '@/components/edit/LoadBar';
import { IssueChips, Overline, Swatch, Tag, ToolButton } from '@/components/edit/primitives';
import { FOCUS_RING, FONT_SIZE, MOTION } from '@/components/edit/style';
import { ROUNDING, differs, idleAllYear, nTerms, type ProfStats } from '@/utils/edit/stats';
import { fmt } from '@/utils/edit/format';
import type { EditModel, ModelClass, ModelProfessor } from '@/utils/edit/model';

const DIGITS = ROUNDING.decimals;

/** Valor de uma métrica com a troca em hover, quando muda o que é exibido */
function Preview({ children }: { children: string }): JSX.Element {
  return <chakra.span color="brand.fg" fontWeight="650"> → {children}</chakra.span>;
}

interface ClassChipProps {
  cls: ModelClass;
  professor: ModelProfessor;
  selected: boolean;
  pinned: boolean;
  changed: boolean;
  onPick: (cls: number) => void;
}

function ClassChip({ cls, professor, selected, pinned, changed, onPick }: ClassChipProps): JSX.Element {
  if (cls.preassigned) {
    return (
      <chakra.span
        display="inline-flex" alignItems="center" gap="6px" fontSize={FONT_SIZE.sm} px="9px" py="4px"
        borderRadius="5px" border="1px dashed" borderColor="border" color="fg.muted"
        title="Pré-atribuída: não pode ser movida aqui"
      >
        <Lock size={12} aria-hidden />
        <chakra.span fontWeight="650">{cls.label}</chakra.span>
        <chakra.span fontSize={FONT_SIZE.xs}>{cls.hours} h</chakra.span>
      </chakra.span>
    );
  }
  const weight = cls.weights[professor.alias] ?? 0;
  return (
    <chakra.button
      type="button"
      display="inline-flex" alignItems="center" gap="6px" fontSize={FONT_SIZE.sm} px="9px" py="4px"
      borderRadius="5px" border="1px solid" bg="bg.subtle"
      borderColor={selected ? 'brand.solid' : 'border'}
      boxShadow={selected ? '0 0 0 1px var(--chakra-colors-brand-solid)' : undefined}
      _hover={{ borderColor: 'brand.solid' }}
      _focusVisible={FOCUS_RING}
      title={`${cls.discipline_name} · peso da atribuição (W_cp): ${weight}`}
      aria-pressed={selected}
      onClick={() => onPick(cls.id)}
    >
      <chakra.span fontWeight="650">{cls.label}</chakra.span>
      <chakra.span fontSize={FONT_SIZE.xs} color="fg.muted">{cls.hours} h</chakra.span>
      <chakra.span
        fontSize={FONT_SIZE.xs} color={weight >= 2 ? 'fg' : 'fg.muted'} fontWeight={weight >= 2 ? '600' : undefined}
      >
        peso {weight}
      </chakra.span>
      {pinned && <Pin size={12} aria-label="Fixada" />}
      {changed && (
        <Box as="span" w="6px" h="6px" borderRadius="full" bg="brand.solid" title="Alterada">
          <VisuallyHidden>alterada</VisuallyHidden>
        </Box>
      )}
    </chakra.button>
  );
}

interface ProfessorCardProps {
  model: EditModel;
  professor: ModelProfessor;
  stats: ProfStats;
  /** O professor após a troca em hover; `null` se ela não o afeta */
  preview: ProfStats | null;
  /** `true` na versão Editada: chips mostram fixações e mudanças, e as turmas podem ser movidas */
  editing: boolean;
  original: string[];
  selected: number | null;
  pins: ReadonlySet<number>;
  onPick: (cls: number) => void;
  onClose: (alias: string) => void;
  onTake: (alias: string) => void;
}

/** Carga, números e turmas de um professor, com acesso ao que mais ele pode assumir */
export const ProfessorCard = memo(function ProfessorCard({
  model, professor, stats, preview, editing, original, selected, pins, onPick, onClose, onTake,
}: ProfessorCardProps): JSX.Element {
  const idle = idleAllYear(professor, stats);
  const changedPreview = preview && preview.total !== stats.total ? preview : null;

  return (
    <Box
      as="article" data-card={professor.alias} bg="bg.panel" border="1px solid" borderColor="border"
      borderRadius="8px" p="14px" display="grid" gap="12px" alignContent="start"
      animation={`edit-rise-in ${MOTION.enter}`}
    >
      <Box display="flex" alignItems="flex-start" gap="8px">
        <Box flex={1}>
          <Text as="h2" fontSize={FONT_SIZE.lg} fontWeight="650">{professor.alias}</Text>
          <Text fontSize={FONT_SIZE.xs} color="fg.muted">
            {professor.name}
            {professor.excluded && (
              <> · <Tag>Fora dos objetivos ({professor.category})</Tag></>
            )}
          </Text>
        </Box>
        <IconButton
          size="xs" variant="ghost" aria-label={`Fechar ${professor.alias}`} title="Fechar"
          onClick={() => onClose(professor.alias)}
        >
          <X />
        </IconButton>
      </Box>

      {idle ? (
        <Text fontSize={FONT_SIZE.sm} color="fg.muted">
          Inativo no S{model.semesters[0]} e no S{model.semesters[1]}: não pode receber turmas neste ano.
        </Text>
      ) : (
        <>
          <Box display="flex" flexWrap="wrap" columnGap="18px" rowGap="4px" fontSize={FONT_SIZE.sm}>
            <span>
              <chakra.span color="fg.muted" mr="4px" title="Peso anual médio (W_p)">Peso anual médio</chakra.span>
              <chakra.b fontSize={FONT_SIZE.lg} fontWeight="650">{fmt(stats.W, DIGITS)}</chakra.b>
              {preview && differs(preview.W, stats.W, DIGITS) && <Preview>{fmt(preview.W, DIGITS)}</Preview>}
            </span>
            <span>
              <chakra.span
                color="fg.muted" mr="4px"
                title="N + PRE + PDS: cada disciplina conta uma vez, inclusive pré-atribuídas e PDS"
              >
                Disciplinas diferentes
              </chakra.span>
              <chakra.b fontSize={FONT_SIZE.lg} fontWeight="650">{nTerms(stats)}</chakra.b>
              {preview && nTerms(preview) !== nTerms(stats) && <Preview>{nTerms(preview)}</Preview>}
            </span>
            <span>
              <chakra.span color="fg.muted" mr="4px">Carga</chakra.span>
              <chakra.b fontSize={FONT_SIZE.lg} fontWeight="650">{stats.total} h</chakra.b>
              {preview && preview.total !== stats.total && <Preview>{`${preview.total} h`}</Preview>}
            </span>
          </Box>
          <LoadBar professor={professor} stats={stats} preview={changedPreview} semesters={model.semesters} />
          <IssueChips problems={stats.problems} />
          {model.semesters.map((semester, index) => {
            if (!professor.active[index]) {
              return (
                <Box key={semester} display="grid" gap="6px">
                  <Overline>S{semester}</Overline>
                  <Text fontSize={FONT_SIZE.sm} color="fg.muted">Inativo no S{semester}</Text>
                </Box>
              );
            }
            const held = stats.ids.filter(id => model.classes[id].semester === semester);
            return (
              <Box key={semester} display="grid" gap="6px">
                <Overline>
                  <Swatch semester={semester} />S{semester} · {preview && preview.load[semester] !== stats.load[semester]
                    ? <>{stats.load[semester]} <chakra.span color="brand.fg" textTransform="none">→ {preview.load[semester]}</chakra.span></>
                    : stats.load[semester]} h
                </Overline>
                <Box display="flex" flexWrap="wrap" gap="6px">
                  {held.map(id => (
                    <ClassChip
                      key={id}
                      cls={model.classes[id]}
                      professor={professor}
                      selected={selected === id}
                      pinned={editing && pins.has(id)}
                      changed={editing && original[id] !== professor.alias}
                      onPick={onPick}
                    />
                  ))}
                  {!held.length && <Text fontSize={FONT_SIZE.sm} color="fg.subtle">Nenhuma turma</Text>}
                </Box>
              </Box>
            );
          })}
        </>
      )}
      {editing && !idle && (
        <ToolButton
          variant="plain" size="xs" h="auto" px={0} justifyContent="flex-start" color="brand.fg"
          fontWeight="550" _hover={{ textDecoration: 'underline' }}
          onClick={() => onTake(professor.alias)}
        >
          <ArrowRight /> Turmas que {professor.alias} pode assumir
        </ToolButton>
      )}
    </Box>
  );
});
