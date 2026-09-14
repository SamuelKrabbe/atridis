export type Professor = {
  "Nome": string;
  "Abreviação": string;
  /** Q, S, V or E so far, but open-ended: any code the sheet uses is valid. */
  "Categoria": string;
  "Ativo semestre 1": number;
  "Ativo semestre 2": number;
  "CH mínima semestre 1": number;
  "CH mínima semestre 2": number;
  "CH excedente ano máxima": number | null;
  "Desbalanceamento máximo": number | null;
  "Repetição ano máxima": number | null;
}

export type Discipline = {
  "Nome": string;
  "Abreviação": string;
  "CH": number;
}

export type Class = {
  "Semestre": number;
  "Disciplina": string;
  "Turma": number;
  "Turno": string;
  "Cursos": string;
  "Professor pré-atribuído": string | null;
}

export type Preference = {
  "Professor": string;
  "Semestre": number;
  "Disciplina": string;
  "Turma": number;
  "Preferência": number;
}

/** { profAbbr: { discAbbr: 1 } } — absence means 0. */
export type EligibilityMatrix = Record<string, Record<string, 1>>;
