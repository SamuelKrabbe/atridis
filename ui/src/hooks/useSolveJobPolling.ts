import { useEffect, useRef } from 'react';
import { fetchSolveStatus } from '@/api/client';
import type { SolveJobStatusResponse } from '@/types/solver';

/** One second, not three: an objective boundary landing mid-interval must not sit stale on screen. */
const POLL_MS = 1000;

/**
 * Reads a solve job every second until `jobId` goes null.
 *
 * Polling is also what keeps the run alive: the API aborts a job nobody has
 * asked about for two minutes. The caller ends the poll by clearing `jobId`
 * from either callback; neither runs after that, nor after the component
 * unmounts.
 */
export function useSolveJobPolling(
  jobId: string | null,
  onStatus: (status: SolveJobStatusResponse) => void,
  onError: (error: unknown) => void,
): void {
  // The effect restarts only with the job, never with a callback's identity.
  const handlers = useRef({ onStatus, onError });
  useEffect(() => {
    handlers.current = { onStatus, onError };
  });

  useEffect(() => {
    if (!jobId) return;
    let subscribed = true;

    const poll = async (): Promise<void> => {
      try {
        const status = await fetchSolveStatus(jobId);
        if (subscribed) handlers.current.onStatus(status);
      } catch (error: unknown) {
        if (subscribed) handlers.current.onError(error);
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
