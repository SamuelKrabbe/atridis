import { useEffect, useRef } from 'react';
import { fetchSolveStatus, isJobGone } from '@/api/client';
import type { SolveJobStatusResponse } from '@/types/solver';

const POLL_MS = 1000;

/**
 * Falhas seguidas toleradas antes de desistir. Uma requisição perdida ou um
 * proxy reiniciando não podem encerrar uma execução saudável.
 */
const MAX_FAILED_POLLS = 5;

/**
 * Consulta um job a cada segundo até `jobId` virar null. Consultar também
 * renova o prazo de acompanhamento da execução.
 *
 * `onError` roda após `MAX_FAILED_POLLS` falhas seguidas, ou na hora se o servidor
 * já não conhece o job (404): repetir não o traria de volta. Zerar `jobId` em
 * um callback encerra a consulta; nenhum callback roda depois disso nem após
 * desmontar.
 */
export function useSolveJobPolling(
  jobId: string | null,
  onStatus: (status: SolveJobStatusResponse) => void,
  onError: (error: unknown) => void,
): void {
  // O efeito reinicia só com o job, nunca com a identidade de um callback.
  const handlers = useRef({ onStatus, onError });
  useEffect(() => {
    handlers.current = { onStatus, onError };
  });

  useEffect(() => {
    if (!jobId) return;
    let subscribed = true;
    let failed = 0;
    // Sem isso, uma resposta mais lenta que o intervalo empilharia requisições.
    let inFlight = false;

    const poll = async (): Promise<void> => {
      if (inFlight) return;
      inFlight = true;
      try {
        const status = await fetchSolveStatus(jobId);
        failed = 0;
        if (subscribed) handlers.current.onStatus(status);
      } catch (error: unknown) {
        failed++;
        if (isJobGone(error) || failed >= MAX_FAILED_POLLS) {
          console.error(`Giving up on solve job ${jobId} after ${failed} failed polls:`, error);
          if (subscribed) handlers.current.onError(error);
        } else {
          console.warn(`Poll ${failed} of solve job ${jobId} failed; retrying:`, error);
        }
      } finally {
        inFlight = false;
      }
    };

    void poll();
    const interval = setInterval(() => void poll(), POLL_MS);
    return () => {
      subscribed = false;
      clearInterval(interval);
    };
  }, [jobId]);
}
