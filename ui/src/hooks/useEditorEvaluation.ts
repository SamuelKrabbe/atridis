import { useRef } from 'react';
import { evaluateSolution, type DatasetPayload } from '@/api/client';
import { useStableCallback } from '@/hooks/useStableCallback';
import type { EditModel } from '@/utils/edit/model';
import { solutionCsv } from '@/utils/edit/solution';
import type { EvaluationResponse } from '@/types/solver';

/** Quantas avaliações ficam em cache */
const CACHE_SIZE = 8;

/**
 * Avalia uma atribuição do editor em `/evaluate`, uma vez por atribuição: os resultados e a
 * exportação dividem a mesma resposta. Rejeita com o ApiError da avaliação.
 */
export function useEditorEvaluation(
  model: EditModel, payload: DatasetPayload,
): (assign: string[]) => Promise<EvaluationResponse> {
  const cache = useRef(new Map<string, Promise<EvaluationResponse>>());
  return useStableCallback((assign: string[]): Promise<EvaluationResponse> => {
    const csv = solutionCsv(model, assign);
    const cached = cache.current.get(csv);
    if (cached) {
      cache.current.delete(csv);
      cache.current.set(csv, cached);
      return cached;
    }
    const file = new File([csv], 'solucao.csv', { type: 'text/csv' });
    const pending = evaluateSolution(payload, file);
    cache.current.set(csv, pending);
    if (cache.current.size > CACHE_SIZE) {
      cache.current.delete(cache.current.keys().next().value!);
    }
    // Uma falha não fica em cache, para a próxima chamada tentar de novo; quem chamou
    // recebe o erro pela promise devolvida.
    pending.catch(() => cache.current.delete(csv));
    return pending;
  });
}
