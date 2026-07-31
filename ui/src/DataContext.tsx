import type { Professor, Discipline, Class, Preference, EligibilityMatrix } from '@/types';
import { useState, type ReactNode } from 'react';
import { DataContext } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';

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
  // Shared solver constraint defaults, configured on the Solver Setup page and
  // reused as-is by the Evaluation and Comparison pages so all three stay in sync.
  maxTeachingOverload: number;
  setMaxTeachingOverload: React.Dispatch<React.SetStateAction<number>>;
  maxImbalance: number;
  setMaxImbalance: React.Dispatch<React.SetStateAction<number>>;
  maxDisciplineRepetition: number;
  setMaxDisciplineRepetition: React.Dispatch<React.SetStateAction<number>>;
  maxPdsRepetition: number;
  setMaxPdsRepetition: React.Dispatch<React.SetStateAction<number>>;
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

  const [maxTeachingOverload, setMaxTeachingOverload] = usePersistentState<number>(
    'solver_max_to',
    4
  );
  const [maxImbalance, setMaxImbalance] = usePersistentState<number>('solver_max_delta', 4);
  const [maxDisciplineRepetition, setMaxDisciplineRepetition] = usePersistentState<number>(
    'solver_max_dr',
    2
  );
  const [maxPdsRepetition, setMaxPdsRepetition] = usePersistentState<number>('solver_max_pds', 2);

  return (
    <DataContext.Provider value={{
      professors, setProfessors,
      disciplines, setDisciplines,
      classes, setClasses,
      preferences, setPreferences,
      eligibility, setEligibility,
      maxTeachingOverload, setMaxTeachingOverload,
      maxImbalance, setMaxImbalance,
      maxDisciplineRepetition, setMaxDisciplineRepetition,
      maxPdsRepetition, setMaxPdsRepetition,
    }}>
      {children}
    </DataContext.Provider>
  );
}

