import raw from '@/defaults.json';
import type { CategoryDefinition } from '@/utils/professorCategories';
import type { StageTimes } from '@/utils/stages';

/** Valores de um navegador novo, antes de qualquer ajuste salvo */
export interface Defaults {
  maxTeachingOverload: number;
  maxImbalance: number;
  maxDisciplineRepetition: number;
  maxPdsRepetition: number;
  stageTimes: StageTimes;
  /** Etapas 1 a 3; a última não tem fator de relaxação */
  relaxation: [number, number, number];
  noTimeLimit: boolean;
  categories: CategoryDefinition[];
}

// O JSON repete SolverDefaults de api/src/config.py, que a UI não pode importar;
// api/tests/test_ui_defaults.py falha quando os dois divergem.
export const DEFAULTS = raw as Defaults;
