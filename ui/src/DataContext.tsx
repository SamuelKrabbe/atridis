import type { Professor, Discipline, Class, Preference, EligibilityMatrix } from '@/types';
import { useState, type ReactNode } from 'react';
import { DataContext } from '@/hooks/useData';

export interface DataContextValue {
  professors: Professor[];
  setProfessors: React.Dispatch<React.SetStateAction<Professor[]>>;
  disciplines: Discipline[];
  setDisciplines: React.Dispatch<React.SetStateAction<Discipline[]>>;
  classes: Class[];
  setClasses: React.Dispatch<React.SetStateAction<Class[]>>;
  preferences: Preference[];
  setPreferences: React.Dispatch<React.SetStateAction<Preference[]>>;
  eligibility: EligibilityMatrix;
  setEligibility: React.Dispatch<React.SetStateAction<EligibilityMatrix>>;
}

const defaultProfessors: Professor[] = [];
const defaultDisciplines: Discipline[] = [];
const defaultClasses: Class[] = [];
const defaultPreferences: Preference[] = [];
const defaultEligibility: EligibilityMatrix = {};

export function DataProvider({ children }: { children: ReactNode }) {
  const [professors, setProfessors] = useState<Professor[]>(defaultProfessors);
  const [disciplines, setDisciplines] = useState<Discipline[]>(defaultDisciplines);
  const [classes, setClasses] = useState<Class[]>(defaultClasses);
  const [preferences, setPreferences] = useState<Preference[]>(defaultPreferences);
  const [eligibility, setEligibility] = useState<EligibilityMatrix>(defaultEligibility);

  return (
    <DataContext.Provider value={{
      professors, setProfessors,
      disciplines, setDisciplines,
      classes, setClasses,
      preferences, setPreferences,
      eligibility, setEligibility,
    }}>
      {children}
    </DataContext.Provider>
  );
}

