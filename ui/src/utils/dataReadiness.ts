import type { Class, Discipline, EligibilityMatrix, Preference, Professor } from '@/types';

export type ReadinessIssue = {
  /** Sidebar tab where the user fixes this */
  tab: string;
  message: string;
  /** Blocking issues fail server-side, so the run is stopped before it starts. */
  blocking: boolean;
};

export type ReadinessInput = {
  professors: Professor[];
  disciplines: Discipline[];
  classes: Class[];
  preferences: Preference[];
  eligibility: EligibilityMatrix;
};

function countEligibilityMarks(
  eligibility: EligibilityMatrix,
  profKeys: string[],
  discKeys: string[],
): number {
  return profKeys.reduce(
    (total, prof) => total + discKeys.filter(disc => eligibility[prof]?.[disc] === 1).length,
    0,
  );
}

/**
 * What the dataset lacks for a run. Anything the API would reject is blocking; no
 * preferences only warns, since every eligible assignment then weighs the same.
 */
export function getReadinessIssues(data: ReadinessInput): ReadinessIssue[] {
  const { professors, disciplines, classes, preferences, eligibility } = data;
  const issues: ReadinessIssue[] = [];

  if (professors.length === 0) {
    issues.push({
      tab: 'Professors',
      message: 'No professors loaded. Add at least one professor, or use Bulk Import.',
      blocking: true,
    });
  }

  if (disciplines.length === 0) {
    issues.push({
      tab: 'Disciplines',
      message: 'No disciplines loaded. Add at least one discipline, or use Bulk Import.',
      blocking: true,
    });
  }

  if (classes.length === 0) {
    issues.push({
      tab: 'Classes',
      message: 'No classes loaded. There is nothing to assign until classes are added.',
      blocking: true,
    });
  }

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);

  const profsMissingAlias: number = professors.length - profKeys.length;
  if (profsMissingAlias > 0) {
    issues.push({
      tab: 'Professors',
      message:
        `${profsMissingAlias} professor(s) have no abbreviation. ` +
        'Abbreviations key the eligibility and preference data, so each one is required.',
      blocking: true,
    });
  }

  const discsMissingAlias: number = disciplines.length - discKeys.length;
  if (discsMissingAlias > 0) {
    issues.push({
      tab: 'Disciplines',
      message:
        `${discsMissingAlias} discipline(s) have no abbreviation. ` +
        'Abbreviations key the class and eligibility data, so each one is required.',
      blocking: true,
    });
  }

  if (profKeys.length > 0 && discKeys.length > 0) {
    if (countEligibilityMarks(eligibility, profKeys, discKeys) === 0) {
      issues.push({
        tab: 'Eligibility',
        message:
          'No professor is marked eligible for any discipline, so no assignment is possible.',
        blocking: true,
      });
    }
  }

  if (preferences.length === 0) {
    issues.push({
      tab: 'Preferences',
      message:
        'No preferences registered. The run will proceed, but every eligible assignment ' +
        'counts the same.',
      blocking: false,
    });
  }

  return issues;
}

/**
 * Nothing loaded at all. On a fresh session, listing everything missing reads as an error
 * the user caused.
 */
export function isDatasetEmpty(data: ReadinessInput): boolean {
  const { professors, disciplines, classes, preferences, eligibility } = data;
  return (
    professors.length === 0
    && disciplines.length === 0
    && classes.length === 0
    && preferences.length === 0
    && Object.keys(eligibility).length === 0
  );
}

export function hasBlockingIssues(issues: ReadinessIssue[]): boolean {
  return issues.some(issue => issue.blocking);
}
