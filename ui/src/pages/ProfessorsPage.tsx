import { useCallback } from 'react';
import { useData } from '@/hooks/useData';
import { PageShell } from '@/components/PageShell';
import { ImportBar } from '@/components/ImportBar';
import {
  DataTable, type Column, type FormField, type DataPageProps,
} from '@/components/DataTable';
import { MonoCell, DotCell } from '@/components/cells';
import type { Professor } from '@/types';
import { PROFESSOR_COLUMNS } from '@/utils/sheetColumns';
import {
  categoryLabel, normalizeCategory, type CategoryDefinition,
} from '@/utils/professorCategories';

const COLUMNS: Column<Professor>[] = [
  { key: 'Nome', label: 'Name', primary: true, width: '200px' },
  { key: 'Abreviação', label: 'Alias', width: '120px' },
  { key: 'Categoria', label: 'Category', width: '120px' },
  { key: 'Ativo semestre 1', group: 'Active', label: 'S1', width: '70px' },
  { key: 'Ativo semestre 2', group: 'Active', label: 'S2', width: '70px' },
  { key: 'CH mínima semestre 1', group: 'Min Teaching Load (STL_min)', label: 'S1', width: '110px' },
  { key: 'CH mínima semestre 2', group: 'Min Teaching Load (STL_min)', label: 'S2', width: '110px' },
  { key: 'CH excedente ano máxima', group: 'Max Teaching Overload', label: '(TO_max)', width: '175px' },
  { key: 'Desbalanceamento máximo', group: 'Max Imbalance', label: '(Δ_max)', width: '130px' },
  { key: 'Repetição ano máxima', group: 'Max Discipline Repetition', label: '(DR_max)', width: '205px' },
];

const FORM_FIELDS: FormField[] = [
  { key: 'Nome', label: 'Name', placeholder: 'João Silva' },
  { key: 'Abreviação', label: 'Alias', placeholder: 'JOAO' },
  { key: 'Categoria', label: 'Category Code', placeholder: 'Q' },
  { key: 'Ativo semestre 1', label: 'Active S1', type: 'select', options: [0, 1] },
  { key: 'Ativo semestre 2', label: 'Active S2', type: 'select', options: [0, 1] },
  { key: 'CH mínima semestre 1', label: 'Min Teaching Load S1 (STL 1)', type: 'number' },
  { key: 'CH mínima semestre 2', label: 'Min Teaching Load S2 (STL 2)', type: 'number' },
  { key: 'CH excedente ano máxima', label: 'Max Teaching Overload (TO)', type: 'number' },
  { key: 'Desbalanceamento máximo', label: 'Max Imbalance (DELTA)', type: 'number' },
  { key: 'Repetição ano máxima', label: 'Max Discipline Repetition (DR)', type: 'number' },
];

const DEFAULT_ROW: Partial<Professor> = {
  'Nome': '', 'Abreviação': '', 'Categoria': 'Q',
  'Ativo semestre 1': 1, 'Ativo semestre 2': 1,
  'CH mínima semestre 1': 8, 'CH mínima semestre 2': 8,
  'CH excedente ano máxima': 4, 'Desbalanceamento máximo': 4, 'Repetição ano máxima': 2,
};

function renderCell(
  key: string,
  value: unknown,
  categories: CategoryDefinition[],
): React.ReactNode {
  if (value === null || value === undefined) return '—';
  if (key === 'Abreviação') return <MonoCell>{String(value)}</MonoCell>;
  if (key === 'Categoria') return categoryLabel(categories, normalizeCategory(value));
  if (key === 'Ativo semestre 1' || key === 'Ativo semestre 2') {
    return value === 1
      ? <DotCell color="green.solid" label="Yes" />
      : <DotCell color="red.solid" label="No" />;
  }
  return String(value);
}

export function ProfessorsPage({ goto }: DataPageProps) {
  const { professors, setProfessors, categories } = useData();
  const renderProfessorCell = useCallback(
    (key: string, value: unknown) => renderCell(key, value, categories),
    [categories]
  );

  return (
    <PageShell 
    title="Professors" 
    description="Name, active semesters, min/max teaching load per semester, imbalance and discipline repetition constraints."
    >
      <ImportBar<Professor>
        onImport={rows => setProfessors(rows)}
        columns={PROFESSOR_COLUMNS}
        label="professors.csv"
        activeCount={professors.length}
      />
      <DataTable<Professor>
        data={professors}
        goto={goto}
        columns={COLUMNS}
        renderCell={renderProfessorCell}
        formFields={FORM_FIELDS}
        defaultNewRow={DEFAULT_ROW}
        onDelete={i => setProfessors(p => p.filter((_, idx) => idx !== i))}
        onAdd={row => setProfessors(p => [...p, row])}
        onEdit={(i, row) => setProfessors(p => p.map((r, idx) => (idx === i ? row : r)))}
      />
    </PageShell>
  );
}
