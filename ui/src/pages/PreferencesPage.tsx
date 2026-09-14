import { HStack, Text } from '@chakra-ui/react';
import { useData } from '@/hooks/useData';
import { PageShell } from '@/components/PageShell';
import { ImportBar } from '@/components/ImportBar';
import {
  DataTable, type Column, type FormField, type DataPageProps,
} from '@/components/DataTable';
import { MonoCell } from '@/components/cells';
import type { Preference } from '@/types';
import { PREFERENCE_COLUMNS } from '@/utils/sheetColumns';

const COLUMNS: Column<Preference>[] = [
  { key: 'Professor', label: 'Professor', primary: true, width: '220px' },
  { key: 'Semestre', label: 'Semester', width: '110px' },
  { key: 'Disciplina', label: 'Discipline', width: '220px' },
  { key: 'Turma', label: 'Class Number', align: 'right', width: '130px' },
  { key: 'Preferência', label: 'Preference', width: '150px' },
];

function PrefBar({ value }: { value: number }) {
  const pct = (value / 10) * 100;
  // Flavor tokens rather than fixed hex, which washes out against the light theme
  const color =
    value >= 8 ? 'var(--chakra-colors-green-fg)'
      : value >= 5 ? 'var(--chakra-colors-yellow-fg)'
        : 'var(--chakra-colors-red-fg)';
  return (
    <HStack gap={2} align="center">
      <div className="pref-bar-track">
        <div className="pref-bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <Text fontSize="xs" fontFamily="mono" fontWeight="500" color={color}>{value}</Text>
    </HStack>
  );
}

function renderCell(key: string, value: unknown): React.ReactNode {
  if (value === null || value === undefined) return '—';
  if (key === 'Professor') return <MonoCell>{String(value)}</MonoCell>;
  if (key === 'Disciplina') return <MonoCell>{String(value)}</MonoCell>;
  if (key === 'Semestre') return <MonoCell>S{Number(value)}</MonoCell>;
  if (key === 'Preferência') return <PrefBar value={Number(value)} />;
  return String(value);
}

export function PreferencesPage({ goto }: DataPageProps) {
  const { preferences, setPreferences, professors, disciplines } = useData();

  const profAbbrs = professors.map(p => p.Abreviação).filter(Boolean);
  const discCodes = disciplines.map(d => d.Abreviação).filter(Boolean);

  const formFields: FormField[] = [
    { key: 'Professor', label: 'Professor', type: 'select', options: profAbbrs },
    { key: 'Semestre', label: 'Semester', type: 'select', options: [1, 2] },
    { key: 'Disciplina', label: 'Discipline', type: 'select', options: discCodes },
    { key: 'Turma', label: 'Class Number', type: 'number' },
    { key: 'Preferência', label: 'Preference (0–10)', type: 'number', placeholder: '10' },
  ];

  return (
    <PageShell 
      title="Preferences" 
      description="Professors' preferences for a given class. Preference (0–10) higher = more preferred."
    >
      <ImportBar<Preference>
        onImport={rows => setPreferences(rows)}
        columns={PREFERENCE_COLUMNS}
        label="preferences.csv"
        activeCount={preferences.length}
      />
      <DataTable<Preference>
        data={preferences}
        goto={goto}
        columns={COLUMNS}
        renderCell={renderCell}
        formFields={formFields}
        defaultNewRow={{ Professor: '', Semestre: 1, Disciplina: '', Turma: 1, Preferência: 10 }}
        onDelete={i => setPreferences(p => p.filter((_, idx) => idx !== i))}
        onAdd={row => setPreferences(p => [...p, row])}
        onEdit={(i, row) => setPreferences(p => p.map((r, idx) => (idx === i ? row : r)))}
      />
    </PageShell>
  );
}
