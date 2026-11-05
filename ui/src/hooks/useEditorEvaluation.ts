import { useRef } from 'react';
import { evaluateSolution, type DatasetPayload } from '@/api/client';
import { useStableCallback } from '@/hooks/useStableCallback';
import type { EditModel } from '@/utils/edit/model';
import { solutionCsv } from '@/utils/edit/solution';
import type { EvaluationResponse } from '@/types/solver';

/**
 * Avalia uma atribuição do editor em `/evaluate`, uma vez por atribuição: os resultados e a
 * exportação dividem a mesma resposta. Rejeita com o ApiError da avaliação.
 */
export function useEditorEvaluation(
  model: EditModel, payload: DatasetPayload,
): (assign: string[]) => Promise<EvaluationResponse> {
  // As atribuições do histórico são imutáveis, então a identidade basta como chave.
  const cache = useRef(new WeakMap<string[], Promise<EvaluationResponse>>());
  return useStableCallback((assign: string[]): Promise<EvaluationResponse> => {
    const cached = cache.current.get(assign);
    if (cached) return cached;
    const file = new File([solutionCsv(model, assign)], 'solucao.csv', { type: 'text/csv' });
    const pending = evaluateSolution(payload, file);
    cache.current.set(assign, pending);
    // Uma falha não fica em cache, para a próxima chamada tentar de novo; quem chamou
    // recebe o erro pela promise devolvida.
    pending.catch(() => cache.current.delete(assign));
    return pending;
  });
}
