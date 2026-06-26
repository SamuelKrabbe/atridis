import { Badge, HStack, Text } from '@chakra-ui/react';
import { useData } from '@/hooks/useData';
import { PageShell } from '@/components/PageShell';
import { ImportBar } from '@/components/ImportBar';
import { DataTable, type Column, type FormField } from '@/components/DataTable';
import type { Section } from '@/types';

const COLUMNS: Column<Section>[] = [
  { key: 'Semestre', label: 'Semester', width: '60px' },
  { key: 'Disciplina', label: 'Discipline', primary: true },
  { key: 'Turma', label: 'Section Number', width: '70px' },
  { key: 'Turno', label: 'Shift', width: '90px' },
  { key: 'Cursos', label: 'Courses' },
  { key: 'Professor pré-atribuído', label: 'Preassigned' },
];

const SHIFT_LABEL: Record<string, string> = { M: 'Morning', V: 'Evening', N: 'Night' };
const SHIFT_COLOR: Record<string, string> = { M: 'yellow', V: 'orange', N: 'blue' };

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

function renderCell(key: string, value: unknown): React.ReactNode {
  if (value === null || value === undefined) return '—';
  if (key === 'Disciplina') return <Badge colorPalette="purple" variant="subtle" fontFamily="mono">{String(value)}</Badge>;
  if (key === 'Semestre') return <Badge colorPalette="gray" variant="subtle" fontFamily="mono">S{Number(value)}</Badge>;
  if (key === 'Turno') {
    const v = String(value);
    return <Badge colorPalette={SHIFT_COLOR[v] || 'gray'} variant="subtle">{SHIFT_LABEL[v] || v}</Badge>;
  }
  if (key === 'Professor pré-atribuído') return <Badge colorPalette="green" variant="subtle" fontFamily="mono">{String(value)}</Badge>;
  if (key === 'Cursos') return <CourseTags value={String(value)} />;
  return String(value);
}

export default function SectionsPage() {
  const { sections, setSections, disciplines, professors } = useData();

  const discCodes = disciplines.map(d => d.Abreviação).filter(Boolean);
  const profAbbrs = professors.map(p => p.Abreviação).filter(Boolean);

  const formFields: FormField[] = [
    { key: 'Semestre', label: 'Semester', type: 'select', options: [1, 2] },
    { key: 'Disciplina', label: 'Discipline', type: 'select', options: discCodes },
    { key: 'Turma', label: 'Section Number', type: 'number' },
    { key: 'Turno', label: 'Shift', type: 'select', options: ['M', 'V', 'N'] },
    { key: 'Cursos', label: 'Courses (+ separated)', placeholder: 'CI+EE+EA' },
    { key: 'Professor pré-atribuído', label: 'Preassigned', type: 'select', options: ['', ...profAbbrs] },
  ];

  const defaultRow: Partial<Section> = {
    Semestre: 1, Disciplina: '', Turma: 1, Turno: 'M', Cursos: '', 'Professor pré-atribuído': null,
  };

  return (
    <PageShell 
      title="Sections" 
      description="Sections to be assigned a professor to. Preassigned slots are fixed by the solver."
    >
      <ImportBar<Section>
        onImport={rows => setSections(rows)}
        label="sections.csv"
      />
      <DataTable<Section>
        data={sections}
        columns={COLUMNS}
        renderCell={(k, v) => renderCell(k, v)}
        formFields={formFields}
        defaultNewRow={defaultRow}
        onDelete={i => setSections(c => c.filter((_, idx) => idx !== i))}
        onAdd={row => setSections(c => [...c, row])}
      />
    </PageShell>
  );
}
