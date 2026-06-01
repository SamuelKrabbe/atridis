import type { Professor, Discipline, ClassSection, Preference, CanTeachMatrix } from './types';
import { useState, type ReactNode } from 'react';
import { DataContext } from './hooks/useData';

export interface DataContextValue {
  professors: Professor[];
  setProfessors: React.Dispatch<React.SetStateAction<Professor[]>>;
  disciplines: Discipline[];
  setDisciplines: React.Dispatch<React.SetStateAction<Discipline[]>>;
  classes: ClassSection[];
  setClasses: React.Dispatch<React.SetStateAction<ClassSection[]>>;
  preferences: Preference[];
  setPreferences: React.Dispatch<React.SetStateAction<Preference[]>>;
  canTeach: CanTeachMatrix;
  setCanTeach: React.Dispatch<React.SetStateAction<CanTeachMatrix>>;
}

const defaultProfessors: Professor[] = [
  { Nome: 'Amaury Antonio de Castro Junior', Abreviação: 'AMAURY', 'Ativo semestre 1': 1, 'Ativo semestre 2': 1, 'CH mínima semestre 1': 8, 'CH mínima semestre 2': 8, 'CH excedente ano máxima': 0, 'Desbalanceamento máximo': null },
  { Nome: 'Ana Karina Salina de Oliveira', Abreviação: 'ANAKARINA', 'Ativo semestre 1': 1, 'Ativo semestre 2': 1, 'CH mínima semestre 1': 10, 'CH mínima semestre 2': 10, 'CH excedente ano máxima': null, 'Desbalanceamento máximo': null },
  { Nome: 'Anderson Bessa da Costa', Abreviação: 'BESSA', 'Ativo semestre 1': 1, 'Ativo semestre 2': 1, 'CH mínima semestre 1': 10, 'CH mínima semestre 2': 10, 'CH excedente ano máxima': null, 'Desbalanceamento máximo': null },
];

const defaultDisciplines: Discipline[] = [
  { Nome: 'AGENTES INTELIGENTES', Abreviação: 'AGINT', CH: 4, 'No. turmas semestre 1': null, 'No. turmas semestre 2': null },
  { Nome: 'ALGORITMOS E PROGRAMAÇÃO', Abreviação: 'PROG', CH: 3, 'No. turmas semestre 1': 5, 'No. turmas semestre 2': 4 },
  { Nome: 'ALGORITMOS E PROGRAMAÇÃO I', Abreviação: 'PROG1', CH: 6, 'No. turmas semestre 1': 8, 'No. turmas semestre 2': 5 },
  { Nome: 'ALGORITMOS E PROGRAMAÇÃO II', Abreviação: 'PROG2', CH: 6, 'No. turmas semestre 1': 4, 'No. turmas semestre 2': 7 },
];

const defaultClasses: ClassSection[] = [
  { Semestre: 1, Disciplina: 'PROG', Turma: 1, Turno: 'M', Cursos: 'CI', 'Professor pré-atribuído': null },
  { Semestre: 1, Disciplina: 'PROG', Turma: 2, Turno: 'M', Cursos: 'EE', 'Professor pré-atribuído': null },
  { Semestre: 1, Disciplina: 'PROG1', Turma: 1, Turno: 'V', Cursos: 'CI', 'Professor pré-atribuído': 'AMAURY' },
];

const defaultPreferences: Preference[] = [
  { Professor: 'AMAURY', Semestre: 1, Disciplina: 'PROG1', Turma: 2, Preferência: 10 },
  { Professor: 'AMAURY', Semestre: 1, Disciplina: 'PROG1', Turma: 3, Preferência: 10 },
  { Professor: 'ANAKARINA', Semestre: 1, Disciplina: 'PROG', Turma: 1, Preferência: 8 },
  { Professor: 'BESSA', Semestre: 1, Disciplina: 'PROG2', Turma: 1, Preferência: 6 },
];

const defaultCanTeach: CanTeachMatrix = {
  AMAURY:    { PROG: 1, PROG1: 1, BD: 1, COMP: 1, IC: 1 },
  ANAKARINA: { PROG: 1, PROG1: 1, PROG2: 1, SEGAUD: 1 },
  BESSA:     { PROG2: 1, ED: 1, AGINT: 1 },
};

export function DataProvider({ children }: { children: ReactNode }) {
  const [professors, setProfessors] = useState<Professor[]>(defaultProfessors);
  const [disciplines, setDisciplines] = useState<Discipline[]>(defaultDisciplines);
  const [classes, setClasses] = useState<ClassSection[]>(defaultClasses);
  const [preferences, setPreferences] = useState<Preference[]>(defaultPreferences);
  const [canTeach, setCanTeach] = useState<CanTeachMatrix>(defaultCanTeach);

  return (
    <DataContext.Provider value={{
      professors, setProfessors,
      disciplines, setDisciplines,
      classes, setClasses,
      preferences, setPreferences,
      canTeach, setCanTeach,
    }}>
      {children}
    </DataContext.Provider>
  );
}

