import { useData } from '@/hooks/useData';
import { PageShell } from '@/components/PageShell';
import { ImportBar } from '@/components/ImportBar';
import {
  DataTable, type Column, type FormField, type DataPageProps,
} from '@/components/DataTable';
import { MonoCell } from '@/components/cells';
import type { Discipline } from '@/types';
import { DISCIPLINE_COLUMNS } from '@/utils/sheetColumns';

const COLUMNS: Column<Discipline>[] = [
  { key: 'Nome', label: 'Nome', primary: true, width: '340px' },
  { key: 'Abreviação', label: 'Abreviação', width: '160px' },
  { key: 'CH', label: 'Carga horária', width: '120px' },
];

const FORM_FIELDS: FormField[] = [
  { key: 'Nome', label: 'Nome', placeholder: 'Cálculo I' },
  { key: 'Abreviação', label: 'Abreviação', placeholder: 'CALC1' },
  { key: 'CH', label: 'Carga horária', type: 'number' },
];

const DEFAULT_ROW: Partial<Discipline> = {
  'Nome': '', 'Abreviação': '', 'CH': 0,
};

function renderCell(key: string, value: unknown): React.ReactNode {
  if (value === null || value === undefined) return '—';
  if (key === 'Abreviação') return <MonoCell>{String(value)}</MonoCell>;
  if (key === 'CH') return <MonoCell>{String(value)}h</MonoCell>;
  return String(value);
}

export function DisciplinesPage({ goto }: DataPageProps) {
  const { disciplines, setDisciplines } = useData();

  return (
    <PageShell title="Disciplinas" description="Nome, abreviação e carga horária.">
      <ImportBar<Discipline>
        onImport={rows => setDisciplines(rows)}
        columns={DISCIPLINE_COLUMNS}
        label="disciplines.csv"
        activeCount={disciplines.length}
      />
      <DataTable<Discipline>
        data={disciplines}
        goto={goto}
        columns={COLUMNS}
        renderCell={renderCell}
        formFields={FORM_FIELDS}
        defaultNewRow={DEFAULT_ROW}
        onDelete={i => setDisciplines(d => d.filter((_, idx) => idx !== i))}
        onAdd={row => setDisciplines(d => [...d, row])}
        onEdit={(i, row) => setDisciplines(d => d.map((r, idx) => (idx === i ? row : r)))}
      />
    </PageShell>
  );
}
