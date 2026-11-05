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
  /**
   * Classes this op pinned, recorded by the reducer when applied so undo
   * removes exactly these. Absent on a draft saved before it existed: none.
   */
  pinned?: number[];
  /** Classes this op unpinned, which undo pins again. Absent: none. */
  unpinned?: number[];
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

/** What `historyReducer` takes */
export type HistoryAction =
  | { type: 'apply'; op: Op }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'togglePin'; cls: number };

/** The solver's solution, untouched, with nothing to undo and nothing pinned */
export function initialHistory(original: string[]): History {
  return { original, assign: original.slice(), past: [], future: [], pins: [] };
}

/** The op that takes an assignment back, its pins included, to before `op` */
export function invertOp(op: Op): Op {
  return {
    label: op.label,
    changes: op.changes.map(c => ({ cls: c.cls, from: c.to, to: c.from })).reverse(),
    ...(op.byOptimizer ? { byOptimizer: true } : {}),
    ...(op.unpinned?.length ? { pinned: op.unpinned } : {}),
    ...(op.pinned?.length ? { unpinned: op.pinned } : {}),
  };
}

/**
 * True when `op` is the step undo would take back. The reducer stores a copy
 * of an applied op, with its pins recorded, so `past.at(-1) === op` fails; the
 * copy keeps `changes` by reference.
 */
export function isLastOp(state: History, op: Op): boolean {
  return state.past.at(-1)?.changes === op.changes;
}

/** Classes whose professor differs from the original */
export function changedIds(assign: string[], original: string[]): number[] {
  return assign.flatMap((alias, id) => (alias !== original[id] ? [id] : []));
}

function sorted(ids: Iterable<number>): number[] {
  return [...ids].sort((a, b) => a - b);
}

/**
 * A new op pins each class it moves and unpins one back on its original
 * professor, so a reoptimization keeps what the user did by hand. A class
 * already pinned stays out of `pinned`, so undoing the move cannot drop a pin
 * the user set before it.
 */
function recordPins(state: History, op: Op): Op {
  if (op.byOptimizer) return op;
  const pinned = new Set<number>();
  const unpinned = new Set<number>();
  const pins = new Set(state.pins);
  for (const c of op.changes) {
    if (c.to === state.original[c.cls]) {
      if (pins.delete(c.cls)) unpinned.add(c.cls);
    } else if (!pins.has(c.cls)) {
      pins.add(c.cls);
      pinned.add(c.cls);
    }
  }
  return {
    ...op,
    ...(pinned.size ? { pinned: sorted(pinned) } : {}),
    ...(unpinned.size ? { unpinned: sorted(unpinned) } : {}),
  };
}

/** Moves the classes and pins and unpins exactly what the op recorded */
function applyOp(state: History, op: Op): Pick<History, 'assign' | 'pins'> {
  const assign = state.assign.slice();
  for (const c of op.changes) assign[c.cls] = c.to;
  const pins = new Set(state.pins);
  for (const id of op.unpinned ?? []) pins.delete(id);
  for (const id of op.pinned ?? []) pins.add(id);
  return { assign, pins: sorted(pins) };
}

/**
 * Applies, undoes and redoes ops, and toggles pins. A toggled pin is not an
 * op: undo never takes it back.
 */
export function historyReducer(state: History, action: HistoryAction): History {
  switch (action.type) {
    case 'apply': {
      const op = recordPins(state, action.op);
      return {
        ...state,
        ...applyOp(state, op),
        past: [...state.past, op],
        future: [],
      };
    }
    case 'undo': {
      const op = state.past.at(-1);
      if (!op) return state;
      return {
        ...state,
        ...applyOp(state, invertOp(op)),
        past: state.past.slice(0, -1),
        future: [...state.future, op],
      };
    }
    case 'redo': {
      const op = state.future.at(-1);
      if (!op) return state;
      return {
        ...state,
        ...applyOp(state, op),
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
