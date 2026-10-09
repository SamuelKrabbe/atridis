import raw from '@/defaults.json';
import type { CategoryDefinition } from '@/utils/professorCategories';
import type { StageTimes } from '@/utils/stages';

/** What a fresh browser starts with, before anything is set or saved */
export interface Defaults {
  maxTeachingOverload: number;
  maxImbalance: number;
  maxDisciplineRepetition: number;
  maxPdsRepetition: number;
  stageTimes: StageTimes;
  /** Stages 1 to 3; the last stage has none after it to relax for */
  relaxation: [number, number, number];
  noTimeLimit: boolean;
  categories: CategoryDefinition[];
}

// The JSON repeats SolverDefaults from api/src/config.py, which the UI cannot
// import; api/tests/test_ui_defaults.py fails when the two drift apart.
export const DEFAULTS = raw as Defaults;
