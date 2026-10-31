import { useEffect, useRef } from 'react';
import { fetchSolveStatus } from '@/api/client';
import type { SolveJobStatusResponse } from '@/types/solver';

/** Short enough that an objective boundary does not sit stale on screen */
const POLL_MS = 1000;

/**
 * Failed polls in a row before the run is given up on. A dropped request or a
 * proxy restart must not end a healthy run; the watch lease outlasts this.
 */
const MAX_FAILED_POLLS = 5;

/**
 * Reads a solve job every second until `jobId` goes null.
 *
 * `onError` runs only after `MAX_FAILED_POLLS` failures in a row, with the
 * last error; a successful poll in between resets the count.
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
    let failed = 0;
    // A reply slower than the interval would otherwise stack requests on a struggling API.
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
        if (failed >= MAX_FAILED_POLLS) {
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
