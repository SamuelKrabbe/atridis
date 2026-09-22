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
  { key: 'Nome', label: 'Nome', primary: true, width: '200px' },
  { key: 'Abreviação', label: 'Abreviação', width: '130px' },
  { key: 'Categoria', label: 'Categoria', width: '120px' },
  { key: 'Ativo semestre 1', group: 'Ativo', label: 'S1', width: '70px' },
  { key: 'Ativo semestre 2', group: 'Ativo', label: 'S2', width: '70px' },
  { key: 'CH mínima semestre 1', group: 'CH mínima (STL_min)', label: 'S1', width: '110px' },
  { key: 'CH mínima semestre 2', group: 'CH mínima (STL_min)', label: 'S2', width: '110px' },
  { key: 'CH excedente ano máxima', group: 'CH excedente máxima', label: '(TO_max)', width: '190px' },
  { key: 'Desbalanceamento máximo', group: 'Desbalanceamento máximo', label: '(Δ_max)', width: '210px' },
  { key: 'Repetição ano máxima', group: 'Repetição máxima por ano', label: '(DR_max)', width: '205px' },
];

const FORM_FIELDS: FormField[] = [
  { key: 'Nome', label: 'Nome', placeholder: 'João Silva' },
  { key: 'Abreviação', label: 'Abreviação', placeholder: 'JOAO' },
  { key: 'Categoria', label: 'Código de categoria', placeholder: 'Q' },
  { key: 'Ativo semestre 1', label: 'Ativo semestre 1', type: 'select', options: [0, 1] },
  { key: 'Ativo semestre 2', label: 'Ativo semestre 2', type: 'select', options: [0, 1] },
  { key: 'CH mínima semestre 1', label: 'CH mínima semestre 1 (STL 1)', type: 'number' },
  { key: 'CH mínima semestre 2', label: 'CH mínima semestre 2 (STL 2)', type: 'number' },
  { key: 'CH excedente ano máxima', label: 'CH excedente máxima (TO)', type: 'number' },
  { key: 'Desbalanceamento máximo', label: 'Desbalanceamento máximo (DELTA)', type: 'number' },
  { key: 'Repetição ano máxima', label: 'Repetição máxima por ano (DR)', type: 'number' },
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
      ? <DotCell color="green.solid" label="Sim" />
      : <DotCell color="red.solid" label="Não" />;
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
    title="Professores" 
    description="Nome, semestres ativos, carga horária mínima e excedente máxima por semestre, desbalanceamento e repetição de disciplina."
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
