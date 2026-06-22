import type { Professor, Discipline, ClassSection, Preference, CanTeachMatrix } from '@/types';
import { useState, type ReactNode } from 'react';
import { DataContext } from '@/hooks/useData';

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

const defaultProfessors: Professor[] = [];
const defaultDisciplines: Discipline[] = [];
const defaultClasses: ClassSection[] = [];
const defaultPreferences: Preference[] = [];
const defaultCanTeach: CanTeachMatrix = {};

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

