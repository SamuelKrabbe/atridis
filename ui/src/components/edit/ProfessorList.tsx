import { memo, useMemo, type JSX } from 'react';
import { Box, Input, chakra } from '@chakra-ui/react';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import { Note, Overline, Tag } from '@/components/edit/primitives';
import { FOCUS_RING, FONT_SIZE, STACKED } from '@/components/edit/style';
import { fmt } from '@/utils/edit/format';
import type { EditModel, ModelProfessor } from '@/utils/edit/model';
import {
  matchClasses, matchProfessors, touchedAliases, type ProfessorFilter,
} from '@/utils/edit/search';
import {
  ROUNDING, idleAllYear, nTerms, type ProfStats, type StatsByProfessor,
} from '@/utils/edit/stats';

const FILTERS: { value: ProfessorFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'open', label: 'Cards abertos' },
  { value: 'problems', label: 'Com problema' },
  { value: 'changed', label: 'Alterados' },
];

/** Fator de folga da mini barra sobre o maior valor entre carga e limite */
const MINI_HEADROOM = 1.1;

function MiniBar({ professor, stats }: { professor: ModelProfessor; stats: ProfStats }): JSX.Element {
  const scale = Math.max(professor.maxLoad, stats.total, 1) * MINI_HEADROOM;
  const outside = stats.total < professor.annualMin || stats.total > professor.maxLoad;
  const range = `${professor.annualMin}${professor.max_overload ? `–${professor.maxLoad}` : ''}`;
  return (
    <span className="mini" title={`${stats.total} h de ${range} h`} aria-hidden>
      <span
        className="fill" data-outside={outside || undefined}
        style={{ width: `${(stats.total / scale) * 100}%` }}
      />
      <span className="min" style={{ left: `${(professor.annualMin / scale) * 100}%` }} />
    </span>
  );
}

interface RowProps {
  professor: ModelProfessor;
  stats: ProfStats;
  open: boolean;
  changed: boolean;
  onFocus: (alias: string) => void;
  onAdd: (alias: string) => void;
}

// Elementos HTML simples, estilizados por um único bloco `css` da lista: props de estilo do
// Chakra em cada linha deixam a lista lenta em máquinas fracas.
const Row = memo(function Row({ professor, stats, open, changed, onFocus, onAdd }: RowProps): JSX.Element {
  const idle = idleAllYear(professor, stats);
  return (
    <div className="row" data-open={open || undefined}>
      <button
        type="button" className="main" aria-current={open ? 'true' : undefined}
        onClick={() => onFocus(professor.alias)}
      >
        <span>
          {stats.problems.length ? (
            <span className="warn" title={`${stats.problems.length} problema(s)`}>
              <AlertTriangle size={13} aria-label="Com problema" />
            </span>
          ) : changed ? (
            <span className="dot" title="Alterado"><span className="sr">alterado</span></span>
          ) : null}
        </span>
        <span className="alias">
          {professor.alias}
          {professor.excluded && <>{' '}<Tag>{professor.category}</Tag></>}
        </span>
        {idle ? (
          <>
            <span className="meta idle">Inativo no ano</span>
            <span />
          </>
        ) : (
          <>
            <span className="meta" title="Peso anual médio e disciplinas diferentes">
              peso {fmt(stats.W, ROUNDING.decimals)} · {nTerms(stats)} disc.
            </span>
            <MiniBar professor={professor} stats={stats} />
          </>
        )}
        <span />
      </button>
      <button
        type="button" className="add" title="Comparar lado a lado" aria-label={`Comparar ${professor.alias}`}
        onClick={() => onAdd(professor.alias)}
      >
        <Plus size={14} aria-hidden />
      </button>
    </div>
  );
});

const ROWS_CSS = {
  '& .row': { position: 'relative', borderLeft: '3px solid transparent', transition: 'background-color 120ms ease' },
  '& .row[data-open]': { borderLeftColor: 'brand.solid', bg: 'brand.subtle' },
  '& .row:hover': { bg: 'brand.subtle' },
  '& .main': {
    width: '100%', textAlign: 'left', display: 'grid', alignItems: 'center', gap: '8px',
    gridTemplateColumns: '14px 1fr auto auto 26px', py: '6px', pl: '9px', pr: '8px', fontSize: FONT_SIZE.sm,
  },
  '& .main:focus-visible, & .add:focus-visible': FOCUS_RING,
  '& .warn': { color: 'red.fg', display: 'inline-flex' },
  '& .dot': { display: 'inline-block', w: '7px', h: '7px', borderRadius: 'full', bg: 'brand.solid' },
  '& .sr': {
    position: 'absolute', w: '1px', h: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap',
  },
  '& .alias': { fontWeight: 600 },
  '& .meta': { fontSize: FONT_SIZE.xs, color: 'fg.muted', whiteSpace: 'nowrap' },
  '& .meta.idle': { color: 'fg.subtle' },
  '& .mini': { position: 'relative', w: '52px', h: '6px', bg: 'bg.muted', borderRadius: '3px' },
  '& .fill': { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: '3px', bg: 'fg.subtle' },
  '& .fill[data-outside]': { bg: 'red.solid' },
  '& .min': { position: 'absolute', top: '-2px', bottom: '-2px', w: '2px', bg: 'fg', opacity: 0.55 },
  '& .add': {
    position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', display: 'inline-flex',
    p: '4px', borderRadius: '4px', color: 'fg.subtle', transition: 'opacity 120ms ease',
  },
  '& .add:hover': { color: 'brand.fg', bg: 'bg.panel' },
  '@media (hover: hover)': {
    '& .add': { opacity: 0 },
    '& .row:hover .add, & .add:focus-visible': { opacity: 1 },
  },
  [STACKED]: {
    maxHeight: '45vh', borderBottom: '1px solid var(--chakra-colors-border)',
  },
} as const;

interface ProfessorListProps {
  model: EditModel;
  stats: StatsByProfessor;
  assign: string[];
  original: string[];
  /** `true` na versão Editada, a única em que algo pode estar "alterado" */
  editing: boolean;
  focus: string[];
  filter: ProfessorFilter;
  query: string;
  onFilter: (filter: ProfessorFilter) => void;
  onQuery: (query: string) => void;
  onFocus: (alias: string) => void;
  onAdd: (alias: string) => void;
  onPickClass: (cls: number) => void;
}

/** Todos os professores, com busca por professor ou turma e filtro do que pede atenção */
export const ProfessorList = memo(function ProfessorList({
  model, stats, assign, original, editing, focus, filter, query, onFilter, onQuery, onFocus, onAdd,
  onPickClass,
}: ProfessorListProps): JSX.Element {
  const touched = useMemo(() => touchedAliases(assign, original), [assign, original]);
  const counts: Record<ProfessorFilter, number> = {
    all: model.professors.length,
    open: focus.length,
    problems: model.professors.filter(p => stats.get(p.alias)!.problems.length).length,
    changed: touched.size,
  };
  const keep: Record<ProfessorFilter, (p: ModelProfessor) => boolean> = {
    all: () => true,
    open: p => focus.includes(p.alias),
    problems: p => stats.get(p.alias)!.problems.length > 0,
    changed: p => touched.has(p.alias),
  };
  const professors = matchProfessors(model, query).filter(keep[filter]);
  const classes = matchClasses(model, query);

  return (
    <Box
      as="nav" aria-label="Professores" bg="bg.subtle" minH={0} overflow="auto"
      display="flex" flexDirection="column" css={ROWS_CSS}
    >
      <Box
        position="sticky" top={0} zIndex={1} bg="bg.subtle" p="12px" display="grid" gap="8px"
        borderBottom="1px solid" borderColor="border"
      >
        <Box position="relative" color="fg.subtle">
          <Box position="absolute" left="9px" top="50%" zIndex={1} transform="translateY(-50%)" pointerEvents="none">
            <Search size={15} aria-hidden />
          </Box>
          <Input
            type="search" size="sm" pl="30px" h="32px" fontSize={FONT_SIZE.sm} bg="bg.panel" color="fg"
            placeholder="Professor ou turma (ex.: BD 2)" value={query} autoComplete="off"
            aria-label="Buscar professor ou turma" onChange={event => onQuery(event.target.value)}
          />
        </Box>
        <Box display="flex" gap="5px" flexWrap="wrap" role="group" aria-label="Filtro">
          {FILTERS.map(({ value, label }) => (
            <chakra.button
              key={value} type="button" fontSize={FONT_SIZE.xs} px="8px" py="3px" borderRadius="full" whiteSpace="nowrap"
              transition="background-color 120ms ease, border-color 120ms ease" _hover={{ borderColor: 'brand.solid' }}
              border="1px solid" aria-pressed={filter === value}
              borderColor={filter === value ? 'brand.solid' : 'border'}
              bg={filter === value ? 'brand.subtle' : undefined}
              color={filter === value ? 'fg' : 'fg.muted'}
              fontWeight={filter === value ? '600' : undefined}
              _focusVisible={FOCUS_RING}
              onClick={() => onFilter(value)}
            >
              {label} {counts[value]}
            </chakra.button>
          ))}
        </Box>
      </Box>
      {classes.length > 0 && (
        <>
          <Overline px="12px" pt="10px" pb="4px">Turmas</Overline>
          {classes.map(c => (
            <chakra.button
              key={c.id} type="button" display="flex" gap="8px" alignItems="center" px="12px"
              py="6px" w="100%" textAlign="left" fontSize={FONT_SIZE.sm} _hover={{ bg: 'brand.subtle' }}
              _focusVisible={FOCUS_RING} onClick={() => onPickClass(c.id)}
            >
              <b>{c.label}</b>
              <chakra.span color="fg.muted">S{c.semester} · {c.hours} h</chakra.span>
              <chakra.span ml="auto" color="fg.muted">{assign[c.id]}</chakra.span>
            </chakra.button>
          ))}
        </>
      )}
      <Overline px="12px" pt="10px" pb="4px">Professores</Overline>
      {professors.map(p => (
        <Row
          key={p.alias}
          professor={p}
          stats={stats.get(p.alias)!}
          open={focus.includes(p.alias)}
          changed={editing && touched.has(p.alias)}
          onFocus={onFocus}
          onAdd={onAdd}
        />
      ))}
      {!professors.length && <Note>Nenhum professor encontrado.</Note>}
    </Box>
  );
});
