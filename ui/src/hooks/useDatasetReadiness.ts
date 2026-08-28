import { useCallback } from 'react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import {
  getReadinessIssues,
  hasBlockingIssues,
  isDatasetEmpty,
  type ReadinessIssue,
} from '@/utils/dataReadiness';

export interface DatasetReadiness {
  issues: ReadinessIssue[];
  /** The API would reject this dataset, so the run is stopped before it starts. */
  incomplete: boolean;
  /** Whether to show the notice: an untouched session is missing everything by definition. */
  show: boolean;
  /** Records that a run was attempted, which un-hides the notice for good. */
  markRunAttempted: () => void;
}

/**
 * What the three run pages need to know about the loaded dataset. `storageKey`
 * is where the run-attempted flag is kept, one per page.
 */
export function useDatasetReadiness(storageKey: string): DatasetReadiness {
  const { professors, disciplines, classes, preferences, eligibility } = useData();
  const dataset = { professors, disciplines, classes, preferences, eligibility };

  const [runAttempted, setRunAttempted] = usePersistentState<boolean>(storageKey, false);

  const issues: ReadinessIssue[] = getReadinessIssues(dataset);

  const markRunAttempted = useCallback((): void => {
    setRunAttempted(true);
  }, [setRunAttempted]);

  return {
    issues,
    incomplete: hasBlockingIssues(issues),
    show: runAttempted || !isDatasetEmpty(dataset),
    markRunAttempted,
  };
}
