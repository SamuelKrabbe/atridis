import { countLabel } from '@/utils/edit/format';
import type { Class, Discipline, EligibilityMatrix, Preference, Professor } from '@/types';

export type ReadinessIssue = {
  /** Aba do menu lateral onde o usuário corrige isto */
  tab: string;
  message: string;
  /** `true` se a API rejeitaria os dados; a execução nem começa */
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
 * Registros carregados por planilha. Na elegibilidade, conta só as marcas entre
 * professores e disciplinas carregados, como a checagem de prontidão.
 */
export function datasetCounts(data: ReadinessInput): Record<keyof ReadinessInput, number> {
  const profKeys = data.professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys = data.disciplines.map(d => d.Abreviação).filter(Boolean);
  return {
    professors: data.professors.length,
    disciplines: data.disciplines.length,
    classes: data.classes.length,
    preferences: data.preferences.length,
    eligibility: countEligibilityMarks(data.eligibility, profKeys, discKeys),
  };
}

/**
 * O que falta aos dados para uma execução. Tudo que a API rejeitaria bloqueia;
 * faltar preferências só gera alerta, pois toda atribuição elegível passa a
 * pesar o mesmo.
 */
export function getReadinessIssues(data: ReadinessInput): ReadinessIssue[] {
  const { professors, disciplines, classes, preferences, eligibility } = data;
  const issues: ReadinessIssue[] = [];

  if (professors.length === 0) {
    issues.push({
      tab: 'Professores',
      message: 'Nenhum professor carregado. Adicione ao menos um professor ou use Importar tudo.',
      blocking: true,
    });
  }

  if (disciplines.length === 0) {
    issues.push({
      tab: 'Disciplinas',
      message: 'Nenhuma disciplina carregada. Adicione ao menos uma disciplina ou use Importar tudo.',
      blocking: true,
    });
  }

  if (classes.length === 0) {
    issues.push({
      tab: 'Turmas',
      message: 'Nenhuma turma carregada. Não há o que atribuir enquanto nenhuma turma for adicionada.',
      blocking: true,
    });
  }

  const profKeys: string[] = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys: string[] = disciplines.map(d => d.Abreviação).filter(Boolean);

  const profsMissingAlias: number = professors.length - profKeys.length;
  if (profsMissingAlias > 0) {
    issues.push({
      tab: 'Professores',
      message:
        `${countLabel(profsMissingAlias, 'professor sem abreviação', 'professores sem abreviação')}. ` +
        'As abreviações identificam os dados de elegibilidade e de preferência, então cada uma é obrigatória.',
      blocking: true,
    });
  }

  const discsMissingAlias: number = disciplines.length - discKeys.length;
  if (discsMissingAlias > 0) {
    issues.push({
      tab: 'Disciplinas',
      message:
        `${countLabel(discsMissingAlias, 'disciplina sem abreviação', 'disciplinas sem abreviação')}. ` +
        'As abreviações identificam os dados de turmas e de elegibilidade, então cada uma é obrigatória.',
      blocking: true,
    });
  }

  if (profKeys.length > 0 && discKeys.length > 0) {
    if (countEligibilityMarks(eligibility, profKeys, discKeys) === 0) {
      issues.push({
        tab: 'Elegibilidade',
        message:
          'Nenhum professor está marcado como elegível para nenhuma disciplina, então nenhuma atribuição é possível.',
        blocking: true,
      });
    }
  }

  if (preferences.length === 0) {
    issues.push({
      tab: 'Preferências',
      message:
        'Nenhuma preferência cadastrada. A execução ocorrerá, mas toda atribuição elegível ' +
        'terá o mesmo peso.',
      blocking: false,
    });
  }

  return issues;
}

/**
 * `true` se nada foi carregado. Numa sessão nova, listar tudo o que falta
 * pareceria um erro do usuário.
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
