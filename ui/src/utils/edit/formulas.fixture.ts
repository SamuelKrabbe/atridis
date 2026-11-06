import type { EditContext } from '@/utils/edit/types';

/*
 * `edit_context(small_data())` e os valores de `reference()` para algumas atribuições, de
 * api/tests/test_edit_formulas.py. Se aquele lado mudar, atualize estes números junto.
 */

/** O que `reference()` dá para um professor numa atribuição */
export interface ExpectedProfessor {
  /** Horas por semestre, na ordem de `EditContext.semesters` */
  load: number[];
  total: number;
  /** W_p; null sem W_p */
  W: number | null;
  /** Célula `N + PRE + PDS`; null para o professor inativo o ano todo */
  nCell: string | null;
  /** Chaves das violações, como `Problem.key` */
  problems: string[];
}

export interface ExpectedCase {
  /** Professor de cada turma, na ordem de `EditContext.classes` */
  assign: string[];
  professors: Record<string, ExpectedProfessor>;
  /** Os quatro objetivos, arredondados como nos relatórios */
  objectives: Record<'1' | '2' | '3' | '4', number>;
}

/** O efeito de passar uma turma da atribuição `solver` a outro professor */
export interface ExpectedMove {
  /** Carga anual de quem assume */
  total: number;
  W: number | null;
  nCell: string | null;
  /** Violações novas de quem assume */
  fresh: string[];
  giverTotal: number;
  /** Violações novas de quem cede */
  giverFresh: string[];
}

export const CONTEXT: EditContext = {
  scale: 100,
  semesters: [1, 2],
  max_pds: 1,
  professors: [
    {"alias": "A", "name": "Professor A", "category": "Q", "excluded": false, "guaranteed_class": true, "in_objectives": true, "active": [true, true], "min_load": [8, 8], "max_overload": 4, "max_imbalance": 4, "max_repetition": 2},
    {"alias": "B", "name": "Professor B", "category": "Q", "excluded": false, "guaranteed_class": true, "in_objectives": true, "active": [true, true], "min_load": [4, 4], "max_overload": 4, "max_imbalance": 8, "max_repetition": 1},
    {"alias": "C", "name": "Professor C", "category": "Q", "excluded": false, "guaranteed_class": true, "in_objectives": true, "active": [true, true], "min_load": [4, 4], "max_overload": 100, "max_imbalance": 8, "max_repetition": 2},
    {"alias": "D", "name": "Professor D", "category": "S", "excluded": true, "guaranteed_class": true, "in_objectives": false, "active": [true, true], "min_load": [4, 0], "max_overload": 100, "max_imbalance": 8, "max_repetition": 2},
    {"alias": "E", "name": "Professor E", "category": "Q", "excluded": false, "guaranteed_class": false, "in_objectives": false, "active": [true, true], "min_load": [0, 0], "max_overload": 100, "max_imbalance": 8, "max_repetition": 2},
    {"alias": "F", "name": "Professor F", "category": "Q", "excluded": false, "guaranteed_class": false, "in_objectives": false, "active": [false, false], "min_load": [0, 0], "max_overload": 100, "max_imbalance": 8, "max_repetition": 2},
    {"alias": "G", "name": "Professor G", "category": "Q", "excluded": false, "guaranteed_class": true, "in_objectives": true, "active": [true, false], "min_load": [4, 0], "max_overload": 100, "max_imbalance": 8, "max_repetition": 2},
  ],
  classes: [
    {"line": 2, "semester": 1, "discipline": "DA", "discipline_name": "Discipline DA", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 5, "B": 1, "C": 1, "D": 1, "E": 1, "G": 1}},
    {"line": 3, "semester": 1, "discipline": "DA", "discipline_name": "Discipline DA", "number": 2, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 2, "B": 1, "C": 1, "D": 1, "E": 1, "G": 1}},
    {"line": 4, "semester": 1, "discipline": "DB", "discipline_name": "Discipline DB", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 1, "B": 4, "C": 1, "D": 1, "E": 1, "G": 3}},
    {"line": 5, "semester": 1, "discipline": "DC", "discipline_name": "Discipline DC", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": "C", "weights": {"C": 10}},
    {"line": 6, "semester": 1, "discipline": "DD", "discipline_name": "Discipline DD", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 7, "B": 1, "C": 1, "D": 1, "E": 1, "G": 8}},
    {"line": 7, "semester": 1, "discipline": "DE", "discipline_name": "Discipline DE", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 1, "B": 1, "C": 1, "D": 1, "E": 2}},
    {"line": 8, "semester": 1, "discipline": "DF", "discipline_name": "Discipline DF", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": "C", "weights": {"C": 10}},
    {"line": 9, "semester": 1, "discipline": "PDS1", "discipline_name": "Discipline PDS1", "number": 1, "hours": 2, "shift": "M", "pds": true, "preassigned": null, "weights": {"A": 1, "C": 2, "E": 1}},
    {"line": 10, "semester": 1, "discipline": "PDS2", "discipline_name": "Discipline PDS2", "number": 1, "hours": 2, "shift": "M", "pds": true, "preassigned": null, "weights": {"A": 1, "C": 1, "E": 1}},
    {"line": 11, "semester": 2, "discipline": "DA", "discipline_name": "Discipline DA", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 3, "B": 1, "C": 1, "D": 1, "E": 1}},
    {"line": 12, "semester": 2, "discipline": "DB", "discipline_name": "Discipline DB", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 1, "B": 6, "C": 1, "D": 1, "E": 1}},
    {"line": 13, "semester": 2, "discipline": "DB", "discipline_name": "Discipline DB", "number": 2, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 1, "B": 2, "C": 1, "D": 1, "E": 1}},
    {"line": 14, "semester": 2, "discipline": "DC", "discipline_name": "Discipline DC", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 1, "B": 1, "C": 9, "D": 1, "E": 1}},
    {"line": 15, "semester": 2, "discipline": "DD", "discipline_name": "Discipline DD", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 2, "B": 1, "C": 1, "D": 1, "E": 1}},
    {"line": 16, "semester": 2, "discipline": "DE", "discipline_name": "Discipline DE", "number": 1, "hours": 4, "shift": "M", "pds": false, "preassigned": null, "weights": {"A": 1, "B": 1, "C": 1, "D": 1, "E": 5}},
    {"line": 17, "semester": 2, "discipline": "PDS1", "discipline_name": "Discipline PDS1", "number": 1, "hours": 2, "shift": "M", "pds": true, "preassigned": null, "weights": {"A": 1, "C": 2, "E": 1}},
  ],
};

export const CASES: Record<string, ExpectedCase> = {
  'solver': {
    assign: ["A", "E", "E", "C", "G", "D", "C", "A", "E", "A", "B", "D", "E", "A", "B", "A"],
    professors: {
      A: {"load": [6, 10], "total": 16, "W": 2.4, "nCell": "2 + PDS", "problems": []},
      B: {"load": [0, 8], "total": 8, "W": 3.5, "nCell": "2", "problems": []},
      C: {"load": [8, 0], "total": 8, "W": 10.0, "nCell": "0 + 2", "problems": []},
      D: {"load": [4, 4], "total": 8, "W": 1.0, "nCell": "2", "problems": []},
      E: {"load": [10, 4], "total": 14, "W": null, "nCell": "3 + PDS", "problems": []},
      F: {"load": [0, 0], "total": 0, "W": null, "nCell": null, "problems": []},
      G: {"load": [4, 0], "total": 4, "W": 8.0, "nCell": "1", "problems": []},
    },
    objectives: {"1": 5.97, "2": 2.4, "3": 1.25, "4": 2},
  },
  'breaks-R3': {
    assign: ["B", "E", "E", "C", "G", "D", "C", "A", "E", "A", "B", "D", "E", "A", "B", "A"],
    professors: {
      A: {"load": [2, 10], "total": 12, "W": 1.75, "nCell": "2 + PDS", "problems": ["R3", "R5"]},
      B: {"load": [4, 8], "total": 12, "W": 2.66, "nCell": "3", "problems": []},
      C: {"load": [8, 0], "total": 8, "W": 10.0, "nCell": "0 + 2", "problems": []},
      D: {"load": [4, 4], "total": 8, "W": 1.0, "nCell": "2", "problems": []},
      E: {"load": [10, 4], "total": 14, "W": null, "nCell": "3 + PDS", "problems": []},
      F: {"load": [0, 0], "total": 0, "W": null, "nCell": null, "problems": []},
      G: {"load": [4, 0], "total": 4, "W": 8.0, "nCell": "1", "problems": []},
    },
    objectives: {"1": 5.6, "2": 1.75, "3": 1.5, "4": 3},
  },
  'breaks-R5': {
    assign: ["B", "E", "E", "C", "G", "D", "C", "A", "E", "A", "B", "D", "E", "A", "B", "A"],
    professors: {
      A: {"load": [2, 10], "total": 12, "W": 1.75, "nCell": "2 + PDS", "problems": ["R3", "R5"]},
      B: {"load": [4, 8], "total": 12, "W": 2.66, "nCell": "3", "problems": []},
      C: {"load": [8, 0], "total": 8, "W": 10.0, "nCell": "0 + 2", "problems": []},
      D: {"load": [4, 4], "total": 8, "W": 1.0, "nCell": "2", "problems": []},
      E: {"load": [10, 4], "total": 14, "W": null, "nCell": "3 + PDS", "problems": []},
      F: {"load": [0, 0], "total": 0, "W": null, "nCell": null, "problems": []},
      G: {"load": [4, 0], "total": 4, "W": 8.0, "nCell": "1", "problems": []},
    },
    objectives: {"1": 5.6, "2": 1.75, "3": 1.5, "4": 3},
  },
  'breaks-R7': {
    assign: ["A", "A", "E", "C", "G", "D", "C", "A", "E", "A", "B", "D", "E", "A", "B", "A"],
    professors: {
      A: {"load": [10, 10], "total": 20, "W": 2.33, "nCell": "2 + PDS", "problems": ["R7-DA"]},
      B: {"load": [0, 8], "total": 8, "W": 3.5, "nCell": "2", "problems": []},
      C: {"load": [8, 0], "total": 8, "W": 10.0, "nCell": "0 + 2", "problems": []},
      D: {"load": [4, 4], "total": 8, "W": 1.0, "nCell": "2", "problems": []},
      E: {"load": [6, 4], "total": 10, "W": null, "nCell": "2 + PDS", "problems": []},
      F: {"load": [0, 0], "total": 0, "W": null, "nCell": null, "problems": []},
      G: {"load": [4, 0], "total": 4, "W": 8.0, "nCell": "1", "problems": []},
    },
    objectives: {"1": 5.96, "2": 2.33, "3": 1.25, "4": 2},
  },
  'breaks-R6': {
    assign: ["A", "E", "E", "C", "G", "D", "C", "E", "E", "A", "B", "D", "E", "A", "B", "A"],
    professors: {
      A: {"load": [4, 10], "total": 14, "W": 2.75, "nCell": "2 + PDS", "problems": ["R3", "R5"]},
      B: {"load": [0, 8], "total": 8, "W": 3.5, "nCell": "2", "problems": []},
      C: {"load": [8, 0], "total": 8, "W": 10.0, "nCell": "0 + 2", "problems": []},
      D: {"load": [4, 4], "total": 8, "W": 1.0, "nCell": "2", "problems": []},
      E: {"load": [12, 4], "total": 16, "W": null, "nCell": "3 + PDS", "problems": ["R6-1"]},
      F: {"load": [0, 0], "total": 0, "W": null, "nCell": null, "problems": []},
      G: {"load": [4, 0], "total": 4, "W": 8.0, "nCell": "1", "problems": []},
    },
    objectives: {"1": 6.06, "2": 2.75, "3": 1.25, "4": 2},
  },
  'breaks-R4': {
    assign: ["A", "A", "E", "C", "G", "D", "C", "A", "A", "A", "B", "D", "E", "A", "B", "A"],
    professors: {
      A: {"load": [12, 10], "total": 22, "W": 2.14, "nCell": "2 + PDS", "problems": ["R4", "R6-1", "R7-DA"]},
      B: {"load": [0, 8], "total": 8, "W": 3.5, "nCell": "2", "problems": []},
      C: {"load": [8, 0], "total": 8, "W": 10.0, "nCell": "0 + 2", "problems": []},
      D: {"load": [4, 4], "total": 8, "W": 1.0, "nCell": "2", "problems": []},
      E: {"load": [4, 4], "total": 8, "W": null, "nCell": "2", "problems": []},
      F: {"load": [0, 0], "total": 0, "W": null, "nCell": null, "problems": []},
      G: {"load": [4, 0], "total": 4, "W": 8.0, "nCell": "1", "problems": []},
    },
    objectives: {"1": 5.91, "2": 2.14, "3": 1.25, "4": 2},
  },
};

export const MOVES: Record<string, ExpectedMove> = {
  '0>B': {"total": 12, "W": 2.66, "nCell": "3", "fresh": [], "giverTotal": 12, "giverFresh": ["R3", "R5"]},
  '0>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": ["R5"], "giverTotal": 12, "giverFresh": ["R3", "R5"]},
  '0>D': {"total": 12, "W": 1.0, "nCell": "3", "fresh": [], "giverTotal": 12, "giverFresh": ["R3", "R5"]},
  '0>E': {"total": 18, "W": null, "nCell": "3 + PDS", "fresh": ["R5"], "giverTotal": 12, "giverFresh": ["R3", "R5"]},
  '0>G': {"total": 8, "W": 4.5, "nCell": "2", "fresh": [], "giverTotal": 12, "giverFresh": ["R3", "R5"]},
  '1>A': {"total": 20, "W": 2.33, "nCell": "2 + PDS", "fresh": ["R7-DA"], "giverTotal": 10, "giverFresh": []},
  '1>B': {"total": 12, "W": 2.66, "nCell": "3", "fresh": [], "giverTotal": 10, "giverFresh": []},
  '1>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": ["R5"], "giverTotal": 10, "giverFresh": []},
  '1>D': {"total": 12, "W": 1.0, "nCell": "3", "fresh": [], "giverTotal": 10, "giverFresh": []},
  '1>G': {"total": 8, "W": 4.5, "nCell": "2", "fresh": [], "giverTotal": 10, "giverFresh": []},
  '2>A': {"total": 20, "W": 2.16, "nCell": "3 + PDS", "fresh": [], "giverTotal": 10, "giverFresh": []},
  '2>B': {"total": 12, "W": 3.66, "nCell": "2", "fresh": ["R7-DB"], "giverTotal": 10, "giverFresh": []},
  '2>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": ["R5"], "giverTotal": 10, "giverFresh": []},
  '2>D': {"total": 12, "W": 1.0, "nCell": "2", "fresh": [], "giverTotal": 10, "giverFresh": []},
  '2>G': {"total": 8, "W": 5.5, "nCell": "2", "fresh": [], "giverTotal": 10, "giverFresh": []},
  '4>A': {"total": 20, "W": 3.16, "nCell": "2 + PDS", "fresh": [], "giverTotal": 0, "giverFresh": ["R3"]},
  '4>B': {"total": 12, "W": 2.66, "nCell": "3", "fresh": [], "giverTotal": 0, "giverFresh": ["R3"]},
  '4>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": ["R5"], "giverTotal": 0, "giverFresh": ["R3"]},
  '4>D': {"total": 12, "W": 1.0, "nCell": "3", "fresh": [], "giverTotal": 0, "giverFresh": ["R3"]},
  '4>E': {"total": 18, "W": null, "nCell": "4 + PDS", "fresh": ["R5"], "giverTotal": 0, "giverFresh": ["R3"]},
  '5>A': {"total": 20, "W": 2.16, "nCell": "3 + PDS", "fresh": [], "giverTotal": 4, "giverFresh": []},
  '5>B': {"total": 12, "W": 2.66, "nCell": "2", "fresh": ["R7-DE"], "giverTotal": 4, "giverFresh": []},
  '5>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": ["R5"], "giverTotal": 4, "giverFresh": []},
  '5>E': {"total": 18, "W": null, "nCell": "4 + PDS", "fresh": ["R5"], "giverTotal": 4, "giverFresh": []},
  '7>C': {"total": 10, "W": 7.33, "nCell": "0 + 2 + PDS", "fresh": ["R5"], "giverTotal": 14, "giverFresh": ["R3", "R5"]},
  '7>E': {"total": 16, "W": null, "nCell": "3 + PDS", "fresh": ["R6-1"], "giverTotal": 14, "giverFresh": ["R3", "R5"]},
  '8>A': {"total": 18, "W": 2.16, "nCell": "2 + PDS", "fresh": ["R6-1"], "giverTotal": 12, "giverFresh": []},
  '8>C': {"total": 10, "W": 7.0, "nCell": "0 + 2 + PDS", "fresh": ["R5"], "giverTotal": 12, "giverFresh": []},
  '9>B': {"total": 12, "W": 2.66, "nCell": "3", "fresh": ["R5"], "giverTotal": 12, "giverFresh": ["R3"]},
  '9>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": [], "giverTotal": 12, "giverFresh": ["R3"]},
  '9>D': {"total": 12, "W": 1.0, "nCell": "3", "fresh": [], "giverTotal": 12, "giverFresh": ["R3"]},
  '9>E': {"total": 18, "W": null, "nCell": "3 + PDS", "fresh": [], "giverTotal": 12, "giverFresh": ["R3"]},
  '10>A': {"total": 20, "W": 2.16, "nCell": "3 + PDS", "fresh": ["R5"], "giverTotal": 4, "giverFresh": ["R3"]},
  '10>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": [], "giverTotal": 4, "giverFresh": ["R3"]},
  '10>D': {"total": 12, "W": 1.0, "nCell": "2", "fresh": [], "giverTotal": 4, "giverFresh": ["R3"]},
  '10>E': {"total": 18, "W": null, "nCell": "3 + PDS", "fresh": [], "giverTotal": 4, "giverFresh": ["R3"]},
  '11>A': {"total": 20, "W": 2.16, "nCell": "3 + PDS", "fresh": ["R5"], "giverTotal": 4, "giverFresh": []},
  '11>B': {"total": 12, "W": 3.0, "nCell": "2", "fresh": ["R5", "R7-DB"], "giverTotal": 4, "giverFresh": []},
  '11>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": [], "giverTotal": 4, "giverFresh": []},
  '11>E': {"total": 18, "W": null, "nCell": "3 + PDS", "fresh": [], "giverTotal": 4, "giverFresh": []},
  '12>A': {"total": 20, "W": 2.16, "nCell": "3 + PDS", "fresh": ["R5"], "giverTotal": 10, "giverFresh": ["R5"]},
  '12>B': {"total": 12, "W": 2.66, "nCell": "3", "fresh": ["R5"], "giverTotal": 10, "giverFresh": ["R5"]},
  '12>C': {"total": 12, "W": 9.66, "nCell": "1 + 1", "fresh": [], "giverTotal": 10, "giverFresh": ["R5"]},
  '12>D': {"total": 12, "W": 1.0, "nCell": "3", "fresh": [], "giverTotal": 10, "giverFresh": ["R5"]},
  '13>B': {"total": 12, "W": 2.66, "nCell": "3", "fresh": ["R5"], "giverTotal": 12, "giverFresh": ["R3"]},
  '13>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": [], "giverTotal": 12, "giverFresh": ["R3"]},
  '13>D': {"total": 12, "W": 1.0, "nCell": "3", "fresh": [], "giverTotal": 12, "giverFresh": ["R3"]},
  '13>E': {"total": 18, "W": null, "nCell": "4 + PDS", "fresh": [], "giverTotal": 12, "giverFresh": ["R3"]},
  '14>A': {"total": 20, "W": 2.16, "nCell": "3 + PDS", "fresh": ["R5"], "giverTotal": 4, "giverFresh": ["R3"]},
  '14>C': {"total": 12, "W": 7.0, "nCell": "1 + 2", "fresh": [], "giverTotal": 4, "giverFresh": ["R3"]},
  '14>D': {"total": 12, "W": 1.0, "nCell": "2", "fresh": [], "giverTotal": 4, "giverFresh": ["R3"]},
  '14>E': {"total": 18, "W": null, "nCell": "4 + PDS", "fresh": [], "giverTotal": 4, "giverFresh": ["R3"]},
  '15>C': {"total": 10, "W": 7.33, "nCell": "0 + 2 + PDS", "fresh": [], "giverTotal": 14, "giverFresh": ["R3"]},
  '15>E': {"total": 16, "W": null, "nCell": "3 + PDS", "fresh": [], "giverTotal": 14, "giverFresh": ["R3"]},
};
