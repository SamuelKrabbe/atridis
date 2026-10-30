import type { JSX } from 'react';
import { Box, IconButton, Input, chakra } from '@chakra-ui/react';
import { AlertTriangle, Plus, Search } from 'lucide-react';
import { Note, Overline, Tag } from '@/components/edit/primitives';
import { FOCUS_RING, FS, STACKED } from '@/components/edit/style';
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
  { value: 'open', label: 'Abertos' },
  { value: 'problems', label: 'Com problema' },
  { value: 'changed', label: 'Alterados' },
];

/** Share of the mini bar's width kept free past the longer of the load and the limit */
const MINI_HEADROOM = 1.1;

function MiniBar({ professor, stats }: { professor: ModelProfessor; stats: ProfStats }): JSX.Element {
  const scale = Math.max(professor.maxLoad, stats.total, 1) * MINI_HEADROOM;
  const outside = stats.total < professor.annualMin || stats.total > professor.maxLoad;
  const range = `${professor.annualMin}${professor.max_overload ? `–${professor.maxLoad}` : ''}`;
  return (
    <Box
      position="relative" w="52px" h="6px" bg="bg.muted" borderRadius="3px"
      title={`${stats.total} h de ${range} h`} aria-hidden
    >
      <Box
        position="absolute" left={0} top={0} bottom={0} borderRadius="3px"
        bg={outside ? 'red.solid' : 'fg.subtle'} style={{ width: `${(stats.total / scale) * 100}%` }}
      />
      <Box
        position="absolute" top="-2px" bottom="-2px" w="2px" bg="fg" opacity={0.55}
        style={{ left: `${(professor.annualMin / scale) * 100}%` }}
      />
    </Box>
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

function Row({ professor, stats, open, changed, onFocus, onAdd }: RowProps): JSX.Element {
  const idle = idleAllYear(professor, stats);
  return (
    <Box
      position="relative" borderLeft="3px solid" borderLeftColor={open ? 'blue.solid' : 'transparent'}
      bg={open ? 'blue.subtle' : undefined} _hover={{ bg: 'blue.subtle' }}
      css={{
        '@media (hover: hover)': {
          '& .add': { opacity: 0 },
          '&:hover .add, & .add:focus-visible': { opacity: 1 },
        },
      }}
    >
      <chakra.button
        type="button" w="100%" textAlign="left" display="grid" alignItems="center" gap="8px"
        gridTemplateColumns="14px 1fr auto auto 26px" py="6px" pl="9px" pr="8px" fontSize={FS.sm}
        _focusVisible={FOCUS_RING} aria-current={open ? 'true' : undefined}
        onClick={() => onFocus(professor.alias)}
      >
        <span>
          {stats.problems.length ? (
            <chakra.span color="red.fg" display="inline-flex" title={`${stats.problems.length} problema(s)`}>
              <AlertTriangle size={13} aria-label="Com problema" />
            </chakra.span>
          ) : changed ? (
            <Box
              as="span" display="inline-block" w="7px" h="7px" borderRadius="full" bg="blue.solid"
              title="Alterado" aria-label="Alterado"
            />
          ) : null}
        </span>
        <chakra.span fontWeight="600">
          {professor.alias}
          {professor.excluded && <>{' '}<Tag>{professor.category}</Tag></>}
        </chakra.span>
        {idle ? (
          <>
            <chakra.span fontSize={FS.xs} color="fg.subtle" whiteSpace="nowrap">Inativo no ano</chakra.span>
            <span />
          </>
        ) : (
          <>
            <chakra.span fontSize={FS.xs} color="fg.muted" whiteSpace="nowrap">
              W {fmt(stats.W, ROUNDING.decimals)} · N {nTerms(stats)}
            </chakra.span>
            <MiniBar professor={professor} stats={stats} />
          </>
        )}
        <span />
      </chakra.button>
      <IconButton
        className="add" size="2xs" variant="ghost" position="absolute" right="8px" top="50%"
        transform="translateY(-50%)" color="fg.subtle" _hover={{ color: 'blue.fg', bg: 'bg.panel' }}
        title="Comparar lado a lado" aria-label={`Comparar ${professor.alias}`}
        onClick={() => onAdd(professor.alias)}
      >
        <Plus />
      </IconButton>
    </Box>
  );
}

interface ProfessorListProps {
  model: EditModel;
  stats: StatsByProfessor;
  assign: string[];
  original: string[];
  /** The version is Editada: only there is anything "changed" */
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

/** Everyone in the instance, searchable by professor or class, and filterable by what needs attention */
export function ProfessorList({
  model, stats, assign, original, editing, focus, filter, query, onFilter, onQuery, onFocus, onAdd,
  onPickClass,
}: ProfessorListProps): JSX.Element {
  const touched = touchedAliases(assign, original);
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
      display="flex" flexDirection="column"
      css={{
        [STACKED]: {
          maxHeight: '45vh', borderBottom: '1px solid var(--chakra-colors-border)',
        },
      }}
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
            type="search" size="sm" pl="30px" h="32px" fontSize={FS.sm} bg="bg.panel" color="fg"
            placeholder="Professor ou turma (ex.: BD 2)" value={query} autoComplete="off"
            aria-label="Buscar professor ou turma" onChange={event => onQuery(event.target.value)}
          />
        </Box>
        <Box display="flex" gap="6px" flexWrap="wrap" role="group" aria-label="Filtro">
          {FILTERS.map(({ value, label }) => (
            <chakra.button
              key={value} type="button" fontSize={FS.xs} px="9px" py="3px" borderRadius="full"
              border="1px solid" aria-pressed={filter === value}
              borderColor={filter === value ? 'blue.solid' : 'border'}
              bg={filter === value ? 'blue.subtle' : undefined}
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
              py="6px" w="100%" textAlign="left" fontSize={FS.sm} _hover={{ bg: 'blue.subtle' }}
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
}
