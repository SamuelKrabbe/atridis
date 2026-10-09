import type { Professor, Discipline, Class, Preference, EligibilityMatrix } from '@/types';
import { useCallback, useRef, type ReactNode } from 'react';
import { DataContext } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { toaster } from '@/components/ui/toaster-instance';
import {
  DEFAULT_CATEGORIES, defaultExcludedCategories, type CategoryDefinition,
} from '@/utils/professorCategories';
import { DEFAULTS } from '@/utils/defaults';
import { isStageTimes, type StageTimes } from '@/utils/stages';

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
  // Set on Solver Setup, reused as-is by Evaluation and Comparison
  maxTeachingOverload: number;
  setMaxTeachingOverload: React.Dispatch<React.SetStateAction<number>>;
  maxImbalance: number;
  setMaxImbalance: React.Dispatch<React.SetStateAction<number>>;
  maxDisciplineRepetition: number;
  setMaxDisciplineRepetition: React.Dispatch<React.SetStateAction<number>>;
  maxPdsRepetition: number;
  setMaxPdsRepetition: React.Dispatch<React.SetStateAction<number>>;
  excludedCategories: string[];
  setExcludedCategories: React.Dispatch<React.SetStateAction<string[]>>;
  /** Names and default exclusions of the category codes, from the settings dialog */
  categories: CategoryDefinition[];
  setCategories: React.Dispatch<React.SetStateAction<CategoryDefinition[]>>;
  /** This tab's budget for each stage, in seconds; NaN while a field is empty */
  stageTimes: StageTimes;
  setStageTimes: React.Dispatch<React.SetStateAction<StageTimes>>;
  /** The budgets saved in the settings dialog, or null to follow the system's */
  savedStageTimes: StageTimes | null;
  setSavedStageTimes: React.Dispatch<React.SetStateAction<StageTimes | null>>;
  /** What a new tab starts with: the saved budgets, else the system's */
  defaultStageTimes: StageTimes;
}

const defaultProfessors: Professor[] = [];
const defaultDisciplines: Discipline[] = [];
const defaultClasses: Class[] = [];
const defaultPreferences: Preference[] = [];
const defaultEligibility: EligibilityMatrix = {};

export function DataProvider({ children }: { children: ReactNode }) {
  // Warn once: the write retries on every change.
  const warnedOfFullStorage = useRef<boolean>(false);

  const warnStorageFull = useCallback((error: unknown): void => {
    if (warnedOfFullStorage.current) return;
    warnedOfFullStorage.current = true;
    toaster.create({
      title: 'Os dados importados não sobreviverão a uma recarga da página',
      description: 'O navegador recusou armazenar as tabelas desta sessão, muito provavelmente '
        + `por excederem sua cota de armazenamento (${error instanceof Error ? error.name : 'erro desconhecido'}). `
        + 'Os dados continuam carregados — exporte-os ou importe-os novamente se recarregar a página.',
      type: 'warning',
      duration: 10000,
      closable: true,
    });
  }, []);

  // sessionStorage: imported CSVs survive a reload, die with the tab.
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

  const [maxTeachingOverload, setMaxTeachingOverload] = usePersistentState<number>(
    'data_max_to',
    DEFAULTS.maxTeachingOverload
  );
  const [maxImbalance, setMaxImbalance] = usePersistentState<number>(
    'data_max_delta',
    DEFAULTS.maxImbalance
  );
  const [maxDisciplineRepetition, setMaxDisciplineRepetition] = usePersistentState<number>(
    'data_max_dr',
    DEFAULTS.maxDisciplineRepetition
  );
  const [maxPdsRepetition, setMaxPdsRepetition] = usePersistentState<number>(
    'data_max_pds',
    DEFAULTS.maxPdsRepetition
  );
  // localStorage: the definitions outlive the tab, unlike the data they describe.
  // Key versioned to drop the English names saved before the pt-BR translation.
  const [categories, setCategories] = usePersistentState<CategoryDefinition[]>(
    'settings_professor_categories_v2',
    DEFAULT_CATEGORIES,
    undefined,
    'local'
  );
  const [excludedCategories, setExcludedCategories] = usePersistentState<string[]>(
    'data_excluded_categories',
    defaultExcludedCategories(categories)
  );

  // Null follows the system's budgets, so a later change to them reaches every
  // browser that never saved its own.
  const [storedStageTimes, setSavedStageTimes] = usePersistentState<StageTimes | null>(
    'settings_stage_times',
    null,
    undefined,
    'local'
  );
  // Anything can write localStorage, so a malformed value counts as none.
  const savedStageTimes: StageTimes | null =
    isStageTimes(storedStageTimes) ? storedStageTimes : null;
  const defaultStageTimes: StageTimes = savedStageTimes ?? DEFAULTS.stageTimes;
  const [stageTimes, setStageTimes] = usePersistentState<StageTimes>(
    'solver_stage_times',
    defaultStageTimes
  );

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
      excludedCategories, setExcludedCategories,
      categories, setCategories,
      stageTimes, setStageTimes,
      savedStageTimes, setSavedStageTimes,
      defaultStageTimes,
    }}>
      {children}
    </DataContext.Provider>
  );
}

