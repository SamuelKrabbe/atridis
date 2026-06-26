import type { Professor, Discipline, Section, Preference, EligibilityMatrix } from '@/types';
import { useState, type ReactNode } from 'react';
import { DataContext } from '@/hooks/useData';

export interface DataContextValue {
  professors: Professor[];
  setProfessors: React.Dispatch<React.SetStateAction<Professor[]>>;
  disciplines: Discipline[];
  setDisciplines: React.Dispatch<React.SetStateAction<Discipline[]>>;
  sections: Section[];
  setSections: React.Dispatch<React.SetStateAction<Section[]>>;
  preferences: Preference[];
  setPreferences: React.Dispatch<React.SetStateAction<Preference[]>>;
  eligibility: EligibilityMatrix;
  setEligibility: React.Dispatch<React.SetStateAction<EligibilityMatrix>>;
}

const defaultProfessors: Professor[] = [];
const defaultDisciplines: Discipline[] = [];
const defaultSections: Section[] = [];
const defaultPreferences: Preference[] = [];
const defaultEligibility: EligibilityMatrix = {};

export function DataProvider({ children }: { children: ReactNode }) {
  const [professors, setProfessors] = useState<Professor[]>(defaultProfessors);
  const [disciplines, setDisciplines] = useState<Discipline[]>(defaultDisciplines);
  const [sections, setSections] = useState<Section[]>(defaultSections);
  const [preferences, setPreferences] = useState<Preference[]>(defaultPreferences);
  const [eligibility, setEligibility] = useState<EligibilityMatrix>(defaultEligibility);

  return (
    <DataContext.Provider value={{
      professors, setProfessors,
      disciplines, setDisciplines,
      sections, setSections,
      preferences, setPreferences,
      eligibility, setEligibility,
    }}>
      {children}
    </DataContext.Provider>
  );
}

