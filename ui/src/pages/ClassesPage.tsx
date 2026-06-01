import { Badge, HStack, Text } from '@chakra-ui/react';
import { useData } from '../hooks/useData';
import { PageShell } from '../components/PageShell';
import { ImportBar } from '../components/ImportBar';
import { DataTable, type Column, type FormField } from '../components/DataTable';
import type { ClassSection } from '../types';

const COLUMNS: Column<ClassSection>[] = [
  { key: 'Semestre', label: 'Sem.', width: '60px' },
  { key: 'Disciplina', label: 'Discipline', primary: true },
  { key: 'Turma', label: 'Section', width: '70px' },
  { key: 'Turno', label: 'Shift', width: '90px' },
  { key: 'Cursos', label: 'Programs' },
  { key: 'Professor pré-atribuído', label: 'Pre-assigned' },
];

const SHIFT_LABEL: Record<string, string> = { M: 'Morning', V: 'Evening', N: 'Night' };
const SHIFT_COLOR: Record<string, string> = { M: 'yellow', V: 'blue', N: 'gray' };

function CourseTags({ value }: { value: string }) {
  const parts = value.split('+').filter(Boolean);
  const visible = parts.slice(0, 3);
  const rest = parts.length - 3;
  return (
    <HStack gap={1} flexWrap="wrap">
      {visible.map(p => (
        <Badge key={p} size="sm" variant="outline" colorPalette="gray" fontFamily="mono" fontSize="xs">{p}</Badge>
      ))}
      {rest > 0 && <Text fontSize="xs" color="fg.muted">+{rest}</Text>}
    </HStack>
  );
}

function renderCell(key: string, value: unknown, row: ClassSection): React.ReactNode {
  if (value === null || value === undefined) return '—';
  if (key === 'Disciplina') return <Badge colorPalette="purple" variant="subtle" fontFamily="mono">{String(value)}</Badge>;
  if (key === 'Semestre') return <Badge colorPalette="gray" variant="subtle" fontFamily="mono">S{value}</Badge>;
  if (key === 'Turno') {
    const v = String(value);
    return <Badge colorPalette={SHIFT_COLOR[v] || 'gray'} variant="subtle">{SHIFT_LABEL[v] || v}</Badge>;
  }
  if (key === 'Professor pré-atribuído') return <Badge colorPalette="green" variant="subtle" fontFamily="mono">{String(value)}</Badge>;
  if (key === 'Cursos') return <CourseTags value={String(value)} />;
  return String(value);
}

export default function ClassesPage() {
  const { classes, setClasses, disciplines, professors } = useData();

  const discCodes = disciplines.map(d => d.Abreviação).filter(Boolean);
  const profAbbrs = professors.map(p => p.Abreviação).filter(Boolean);

  const formFields: FormField[] = [
    { key: 'Semestre', label: 'Semester', type: 'select', options: [1, 2] },
    { key: 'Disciplina', label: 'Discipline', type: 'select', options: discCodes },
    { key: 'Turma', label: 'Section #', type: 'number' },
    { key: 'Turno', label: 'Shift', type: 'select', options: ['M', 'V', 'N'] },
    { key: 'Cursos', label: 'Programs (+ separated)', placeholder: 'CI+EE+EA' },
    { key: 'Professor pré-atribuído', label: 'Pre-assigned', type: 'select', options: ['', ...profAbbrs] },
  ];

  const defaultRow: Partial<ClassSection> = {
    Semestre: 1, Disciplina: '', Turma: 1, Turno: 'M', Cursos: '', 'Professor pré-atribuído': null,
  };

  return (
    <PageShell title="Classes" description="Scheduled sections to be assigned a professor. Pre-assigned slots are fixed by the optimizer.">
      <ImportBar<ClassSection>
        onImport={rows => setClasses(rows)}
        label="classes.csv"
      />
      <DataTable<ClassSection>
        data={classes}
        columns={COLUMNS}
        renderCell={(k, v, r) => renderCell(k, v, r)}
        formFields={formFields}
        defaultNewRow={defaultRow}
        onDelete={i => setClasses(c => c.filter((_, idx) => idx !== i))}
        onAdd={row => setClasses(c => [...c, row])}
      />
    </PageShell>
  );
}
