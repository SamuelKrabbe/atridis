export type Professor = {
  "Nome": string;
  "Abreviação": string;
  "Ativo semestre 1": number;
  "Ativo semestre 2": number;
  "CH mínima semestre 1": number;
  "CH mínima semestre 2": number;
  "CH excedente ano máxima": number | null;
  "Desbalanceamento máximo": number | null;
}

export type Discipline = {
  "Nome": string;
  "Abreviação": string;
  "CH": number;
  "No. turmas semestre 1": number | null;
  "No. turmas semestre 2": number | null;
}

export type ClassSection = {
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

/** { profAbbr: { discAbbr: 1 } } — absence means 0 */
export type CanTeachMatrix = Record<string, Record<string, 1>>;
