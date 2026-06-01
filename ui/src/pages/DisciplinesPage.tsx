import { Badge } from '@chakra-ui/react';
import { useData } from '../hooks/useData';
import { PageShell } from '../components/PageShell';
import { ImportBar } from '../components/ImportBar';
import { DataTable, type Column, type FormField } from '../components/DataTable';
import type { Discipline } from '../types';

const COLUMNS: Column<Discipline>[] = [
  { key: 'Nome', label: 'Discipline Name', primary: true },
  { key: 'Abreviação', label: 'Code' },
  { key: 'CH', label: 'WH / wk' },
  { key: 'No. turmas semestre 1', label: 'Sections S1' },
  { key: 'No. turmas semestre 2', label: 'Sections S2' },
];

const FORM_FIELDS: FormField[] = [
  { key: 'Nome', label: 'Full Name', placeholder: 'Cálculo I' },
  { key: 'Abreviação', label: 'Code', placeholder: 'CALC1' },
  { key: 'CH', label: 'Weekly Hours', type: 'number' },
  { key: 'No. turmas semestre 1', label: 'Sections S1', type: 'number' },
  { key: 'No. turmas semestre 2', label: 'Sections S2', type: 'number' },
];

const DEFAULT_ROW: Partial<Discipline> = {
  Nome: '', Abreviação: '', CH: 0,
  'No. turmas semestre 1': null, 'No. turmas semestre 2': null,
};

function renderCell(key: string, value: unknown): React.ReactNode {
  if (value === null || value === undefined) return '—';
  if (key === 'Abreviação') return <Badge colorPalette="purple" variant="subtle" fontFamily="mono">{String(value)}</Badge>;
  if (key === 'CH') return <Badge colorPalette="blue" variant="subtle">{String(value)}h</Badge>;
  return String(value);
}

export default function DisciplinesPage() {
  const { disciplines, setDisciplines } = useData();

  return (
    <PageShell title="Disciplines" description="Course catalog with weekly workload hours and number of sections per semester.">
      <ImportBar<Discipline>
        onImport={rows => setDisciplines(rows)}
        label="disciplines.csv"
      />
      <DataTable<Discipline>
        data={disciplines}
        columns={COLUMNS}
        renderCell={renderCell}
        formFields={FORM_FIELDS}
        defaultNewRow={DEFAULT_ROW}
        onDelete={i => setDisciplines(d => d.filter((_, idx) => idx !== i))}
        onAdd={row => setDisciplines(d => [...d, row])}
      />
    </PageShell>
  );
}
