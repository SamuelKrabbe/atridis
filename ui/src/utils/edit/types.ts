/** Um professor como `POST /edit/context` o descreve, com os limites já resolvidos */
export interface EditProfessor {
  alias: string;
  name: string;
  category: string;
  /** `true` se a categoria o deixa fora dos objetivos */
  excluded: boolean;
  /** P_atrib: tem carga mínima ou turma pré-atribuída; só estes têm W_p */
  guaranteed_class: boolean;
  /** P_otm: os professores sobre os quais os quatro objetivos são calculados */
  in_objectives: boolean;
  /** Por semestre, na ordem de `EditContext.semesters` */
  active: boolean[];
  /** Por semestre, na ordem de `EditContext.semesters` */
  min_load: number[];
  /** TO_max: horas além do mínimo anual que o professor pode assumir */
  max_overload: number;
  /** Δ_max: maior diferença entre os semestres, em horas */
  max_imbalance: number;
  /** DR_max: máximo de turmas de uma mesma disciplina por professor */
  max_repetition: number;
}

/** Uma turma como `POST /edit/context` a descreve */
export interface EditClass {
  /** Linha no CSV de Turmas, pela qual o destino de um problema a aponta */
  line: number;
  semester: number;
  discipline: string;
  discipline_name: string;
  number: number;
  hours: number;
  /** M, T, N ou I; qualquer outro valor é exibido como veio */
  shift: string;
  pds: boolean;
  /** Alias do professor pré-atribuído, se houver */
  preassigned: string | null;
  /** W_cp de cada professor que pode assumir a turma; só pesos positivos */
  weights: Record<string, number>;
}

/** Corpo da resposta de `POST /edit/context` */
export interface EditContext {
  /** A escala inteira do otimizador para W_p (`PDTFModel.SCALE`) */
  scale: number;
  semesters: number[];
  /** Máximo de turmas PDS por professor em um semestre */
  max_pds: number;
  professors: EditProfessor[];
  classes: EditClass[];
}
