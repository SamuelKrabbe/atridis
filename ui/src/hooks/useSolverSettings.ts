import type { Dispatch, SetStateAction } from 'react';
import type { StageParams } from '@/api/client';
import { usePersistentState } from '@/hooks/usePersistentState';
import { DEFAULTS } from '@/utils/defaults';
import type { StageTimes } from '@/utils/stages';

type Setter<T> = Dispatch<SetStateAction<T>>;

export interface SolverSettings {
  obj1Relaxation: number;
  setObj1Relaxation: Setter<number>;
  obj2Relaxation: number;
  setObj2Relaxation: Setter<number>;
  obj3Relaxation: number;
  setObj3Relaxation: Setter<number>;
  noTimeLimit: boolean;
  setNoTimeLimit: Setter<boolean>;
}

/**
 * Fatores de relaxação e "sem limite de tempo" da aba do otimizador, guardados na sessão.
 * Os tempos das etapas ficam no DataContext.
 */
export function useSolverSettings(): SolverSettings {
  const [obj1Relaxation, setObj1Relaxation] = usePersistentState<number>(
    'solver_obj1_relaxation', DEFAULTS.relaxation[0],
  );
  const [obj2Relaxation, setObj2Relaxation] = usePersistentState<number>(
    'solver_obj2_relaxation', DEFAULTS.relaxation[1],
  );
  const [obj3Relaxation, setObj3Relaxation] = usePersistentState<number>(
    'solver_obj3_relaxation', DEFAULTS.relaxation[2],
  );
  const [noTimeLimit, setNoTimeLimit] = usePersistentState<boolean>(
    'solver_no_time_limit', DEFAULTS.noTimeLimit,
  );
  return {
    obj1Relaxation, setObj1Relaxation, obj2Relaxation, setObj2Relaxation,
    obj3Relaxation, setObj3Relaxation, noTimeLimit, setNoTimeLimit,
  };
}

/** Orçamento e fator de relaxação de cada etapa; a última não tem fator */
export function stageParams(times: StageTimes, settings: SolverSettings): StageParams[] {
  const relaxations = [settings.obj1Relaxation, settings.obj2Relaxation, settings.obj3Relaxation];
  return times.map((time, index) => ({ time, relaxation: relaxations[index] ?? 0 }));
}
