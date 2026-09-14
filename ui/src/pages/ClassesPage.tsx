import { HStack, Text } from '@chakra-ui/react';
import { useData } from '@/hooks/useData';
import { PageShell } from '@/components/PageShell';
import { ImportBar } from '@/components/ImportBar';
import {
  DataTable, type Column, type FormField, type DataPageProps,
} from '@/components/DataTable';
import { MonoCell, DotCell, ChipCell } from '@/components/cells';
import type { Class } from '@/types';
import { CLASS_COLUMNS } from '@/utils/sheetColumns';

const COLUMNS: Column<Class>[] = [
  { key: 'Semestre', label: 'Semester', width: '90px' },
  { key: 'Disciplina', label: 'Discipline', primary: true, width: '190px' },
  { key: 'Turma', label: 'Class Number', align: 'right', width: '120px' },
  { key: 'Turno', label: 'Shift', width: '90px' },
  { key: 'Cursos', label: 'Courses', width: '200px' },
  { key: 'Professor pré-atribuído', label: 'Preassigned', width: '170px' },
];

const SHIFT_LABEL: Record<string, string> = { M: 'Morning', V: 'Afternoon', N: 'Night' };
const SHIFT_DOT: Record<string, string> = { M: 'yellow.solid', V: 'orange.solid', N: 'blue.solid' };

function CourseList({ value }: { value: string }) {
  const parts = value.split('+').filter(Boolean);
  const visible = parts.slice(0, 3);
  const rest = parts.length - 3;
  return (
    <HStack gap={2} flexWrap="wrap">
      <MonoCell>{visible.join(' ')}</MonoCell>
      {rest > 0 && <Text fontSize="xs" color="fg.muted">+{rest}</Text>}
    </HStack>
  );
}

function renderCell(key: string, value: unknown): React.ReactNode {
  if (value === null || value === undefined) return '—';
  if (key === 'Disciplina') return <MonoCell>{String(value)}</MonoCell>;
  if (key === 'Semestre') return <MonoCell>S{Number(value)}</MonoCell>;
  if (key === 'Turno') {
    const v = String(value);
    return <DotCell color={SHIFT_DOT[v] ?? 'fg.muted'} label={SHIFT_LABEL[v] ?? v} />;
  }
  // Preassignment is the exception in this column — most classes are free for the solver.
  if (key === 'Professor pré-atribuído') return <ChipCell>{String(value)}</ChipCell>;
  if (key === 'Cursos') return <CourseList value={String(value)} />;
  return String(value);
}

export function ClassesPage({ goto }: DataPageProps) {
  const { classes, setClasses, disciplines, professors } = useData();

  const discCodes = disciplines.map(d => d.Abreviação).filter(Boolean);
  const profAbbrs = professors.map(p => p.Abreviação).filter(Boolean);

  const formFields: FormField[] = [
    { key: 'Semestre', label: 'Semester', type: 'select', options: [1, 2] },
    { key: 'Disciplina', label: 'Discipline', type: 'select', options: discCodes },
    { key: 'Turma', label: 'Class Number', type: 'number' },
    { key: 'Turno', label: 'Shift', type: 'select', options: ['M', 'V', 'N'] },
    { key: 'Cursos', label: 'Courses (+ separated)', placeholder: 'CI+EE+EA' },
    { key: 'Professor pré-atribuído', label: 'Preassigned', type: 'select', options: ['', ...profAbbrs] },
  ];

  const defaultRow: Partial<Class> = {
    Semestre: 1, Disciplina: '', Turma: 1, Turno: 'M', Cursos: '', 'Professor pré-atribuído': null,
  };

  return (
    <PageShell 
      title="Classes" 
      description="Classes to be assigned a professor to. Preassigned slots are fixed by the solver."
    >
      <ImportBar<Class>
        onImport={rows => setClasses(rows)}
        columns={CLASS_COLUMNS}
        label="classes.csv"
        activeCount={classes.length}
      />
      <DataTable<Class>
        data={classes}
        goto={goto}
        columns={COLUMNS}
        renderCell={(k, v) => renderCell(k, v)}
        formFields={formFields}
        defaultNewRow={defaultRow}
        onDelete={i => setClasses(c => c.filter((_, idx) => idx !== i))}
        onAdd={row => setClasses(c => [...c, row])}
        onEdit={(i, row) => setClasses(c => c.map((r, idx) => (idx === i ? row : r)))}
      />
    </PageShell>
  );
}
