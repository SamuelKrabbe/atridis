import type { Professor, Discipline, Class, Preference, EligibilityMatrix } from '@/types';
import { useCallback, useRef, type ReactNode } from 'react';
import { DataContext } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { toaster } from '@/components/ui/toaster-instance';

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
  // reused as-is by the Evaluation and Comparison pages so all three stay in sync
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
  // One toast per session: the write is retried on every change, and the user can act on
  // the warning only once anyway
  const warnedOfFullStorage = useRef<boolean>(false);

  const warnStorageFull = useCallback((error: unknown): void => {
    if (warnedOfFullStorage.current) return;
    warnedOfFullStorage.current = true;
    toaster.create({
      title: 'Imported data will not survive a reload',
      description: 'The browser refused to store this session\'s tables, most likely because '
        + `they exceed its storage quota (${error instanceof Error ? error.name : 'unknown error'}). `
        + 'The data is still loaded — export or re-import it if you reload the page.',
      type: 'warning',
      duration: 10000,
      closable: true,
    });
  }, []);

  // Persisted so a reload does not throw away imported CSVs. Session-scoped, matching the
  // rest of the app: the data lives as long as the tab does
  const [professors, setProfessors] = usePersistentState<Professor[]>(
    'data_professors', defaultProfessors, warnStorageFull
  );
  const [disciplines, setDisciplines] = usePersistentState<Discipline[]>(
    'data_disciplines', defaultDisciplines, warnStorageFull
  );
  const [classes, setClasses] = usePersistentState<Class[]>(
    'data_classes', defaultClasses, warnStorageFull
  );
  const [preferences, setPreferences] = usePersistentState<Preference[]>(
    'data_preferences', defaultPreferences, warnStorageFull
  );
  const [eligibility, setEligibility] = usePersistentState<EligibilityMatrix>(
    'data_eligibility', defaultEligibility, warnStorageFull
  );

  // Deliberately not prefixed `solver_`: SolverSetupPage clears every key under that prefix
  // on reload to drop a stale run, which used to take these bounds down with it
  const [maxTeachingOverload, setMaxTeachingOverload] = usePersistentState<number>(
    'data_max_to',
    4
  );
  const [maxImbalance, setMaxImbalance] = usePersistentState<number>('data_max_delta', 4);
  const [maxDisciplineRepetition, setMaxDisciplineRepetition] = usePersistentState<number>(
    'data_max_dr',
    2
  );
  const [maxPdsRepetition, setMaxPdsRepetition] = usePersistentState<number>('data_max_pds', 2);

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

