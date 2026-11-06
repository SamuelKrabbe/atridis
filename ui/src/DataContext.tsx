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
  // Editados em `SolverSetupPage`; a avaliação e a comparação usam os mesmos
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
  /** Nomes e exclusões padrão dos códigos de categoria, definidos no diálogo de configurações */
  categories: CategoryDefinition[];
  setCategories: React.Dispatch<React.SetStateAction<CategoryDefinition[]>>;
  /** Orçamento de tempo de cada etapa nesta aba, em segundos; NaN enquanto o campo está vazio */
  stageTimes: StageTimes;
  setStageTimes: React.Dispatch<React.SetStateAction<StageTimes>>;
  /** Orçamentos salvos no diálogo de configurações, ou null para seguir os do sistema */
  savedStageTimes: StageTimes | null;
  setSavedStageTimes: React.Dispatch<React.SetStateAction<StageTimes | null>>;
  /** Valor inicial de uma aba nova: os orçamentos salvos ou, se não houver, os do sistema */
  defaultStageTimes: StageTimes;
}

const defaultProfessors: Professor[] = [];
const defaultDisciplines: Discipline[] = [];
const defaultClasses: Class[] = [];
const defaultPreferences: Preference[] = [];
const defaultEligibility: EligibilityMatrix = {};

// “Disse-lhes Jesus: E vós quem dizeis que eu sou? Simão Pedro respondeu: Tu és
// o Cristo, o Filho de Deus vivo! Jesus, então, lhe disse: Feliz és, Simão,
// filho de Jonas, porque não foi a carne nem o sangue que te revelou isto, mas
// meu Pai que está nos céus. E eu te declaro: tu és Pedro, e sobre esta pedra
// edificarei a minha Igreja; as portas do inferno não prevalecerão contra ela.
// Eu te darei as chaves do Reino dos Céus: tudo o que ligares na terra será
// ligado nos céus, e tudo o que desligares na terra será desligado nos céus.”
// Mt 16,15-19

export function DataProvider({ children }: { children: ReactNode }) {
  // Avisa uma única vez: a gravação é repetida a cada mudança.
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

  // sessionStorage: os CSVs importados sobrevivem a um recarregamento, mas não ao fechar a aba.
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
  // localStorage: as definições sobrevivem à aba, ao contrário dos dados que descrevem.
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

  // Null segue os orçamentos do sistema, para uma mudança neles chegar a quem nunca salvou os seus.
  const [storedStageTimes, setSavedStageTimes] = usePersistentState<StageTimes | null>(
    'settings_stage_times',
    null,
    undefined,
    'local'
  );
  // Qualquer um pode gravar no localStorage: um valor malformado conta como ausente.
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

