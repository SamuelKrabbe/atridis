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
  /** `true` se a API rejeitaria os dados; a execução nem começa */
  incomplete: boolean;
  /** `true` se o aviso deve aparecer: após uma tentativa ou com algo carregado */
  show: boolean;
  /** Registra uma tentativa de execução, o que passa a exibir o aviso */
  markRunAttempted: () => void;
}

/**
 * O estado dos dados carregados que as três páginas de execução usam.
 * `storageKey` guarda, por página, se já houve tentativa de execução.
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
