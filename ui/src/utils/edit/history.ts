/** One class changing hands */
export interface Move {
  /** `ModelClass.id` */
  cls: number;
  from: string;
  to: string;
}

/** One undoable step: a move, or every move an accepted proposal makes */
export interface Op {
  /** pt-BR, shown in the toast and the history */
  label: string;
  changes: Move[];
  /**
   * Made by a reoptimization. It moves only classes nobody pinned, and must not
   * pin them: the next run would then freeze what the optimizer chose.
   */
  byOptimizer?: boolean;
}

/** An assignment with its undo stack. Persisted by `draft.ts`, minus `original`. */
export interface History {
  /** The solution as the solver produced it; never edited */
  original: string[];
  assign: string[];
  past: Op[];
  future: Op[];
  /** Classes the next reoptimization keeps where they are, by `ModelClass.id` */
  pins: number[];
}

export type HistoryAction =
  | { type: 'apply'; op: Op }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'togglePin'; cls: number };

export function initialHistory(original: string[]): History {
  return { original, assign: original.slice(), past: [], future: [], pins: [] };
}

export function invertOp(op: Op): Op {
  return {
    label: op.label,
    changes: op.changes.map(c => ({ cls: c.cls, from: c.to, to: c.from })).reverse(),
    ...(op.byOptimizer ? { byOptimizer: true } : {}),
  };
}

/** Classes whose professor differs from the original */
export function changedIds(assign: string[], original: string[]): number[] {
  return assign.flatMap((alias, id) => (alias !== original[id] ? [id] : []));
}

/**
 * A moved class is pinned and one back on its original professor is not, so a
 * reoptimization keeps what the user did by hand. A class pinned on purpose
 * while unchanged stays so until it is unpinned.
 */
function applyChanges(state: History, op: Op): Pick<History, 'assign' | 'pins'> {
  const assign = state.assign.slice();
  const pins = new Set(state.pins);
  for (const c of op.changes) {
    assign[c.cls] = c.to;
    if (op.byOptimizer) continue;
    if (c.to === state.original[c.cls]) pins.delete(c.cls);
    else pins.add(c.cls);
  }
  return { assign, pins: [...pins].sort((a, b) => a - b) };
}

export function historyReducer(state: History, action: HistoryAction): History {
  switch (action.type) {
    case 'apply':
      return {
        ...state,
        ...applyChanges(state, action.op),
        past: [...state.past, action.op],
        future: [],
      };
    case 'undo': {
      const op = state.past.at(-1);
      if (!op) return state;
      return {
        ...state,
        ...applyChanges(state, invertOp(op)),
        past: state.past.slice(0, -1),
        future: [...state.future, op],
      };
    }
    case 'redo': {
      const op = state.future.at(-1);
      if (!op) return state;
      return {
        ...state,
        ...applyChanges(state, op),
        past: [...state.past, op],
        future: state.future.slice(0, -1),
      };
    }
    case 'togglePin': {
      const pinned = state.pins.includes(action.cls);
      return {
        ...state,
        pins: pinned
          ? state.pins.filter(id => id !== action.cls)
          : [...state.pins, action.cls].sort((a, b) => a - b),
      };
    }
  }
}
