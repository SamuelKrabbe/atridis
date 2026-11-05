/** Uma turma que troca de professor */
export interface Move {
  /** `ModelClass.id` */
  cls: number;
  from: string;
  to: string;
}

/** Um passo desfazível: uma mudança, ou todas as de uma proposta aceita */
export interface Op {
  /** pt-BR, exibido no aviso e no histórico */
  label: string;
  changes: Move[];
  /**
   * `true` se veio de uma reotimização. Não fixa as turmas que move: a próxima
   * execução congelaria o que o otimizador escolheu.
   */
  byOptimizer?: boolean;
  /**
   * Turmas que esta op fixou, registradas pelo reducer, para o desfazer
   * desafixar exatamente estas. Ausente em rascunhos antigos.
   */
  pinned?: number[];
  /** Turmas que esta op desafixou; o desfazer as fixa de novo */
  unpinned?: number[];
}

/** Uma atribuição com sua pilha de desfazer; `draft.ts` a persiste sem `original` */
export interface History {
  /** A solução do otimizador; nunca editada */
  original: string[];
  assign: string[];
  past: Op[];
  future: Op[];
  /** Turmas fixadas, por `ModelClass.id`: a próxima reotimização as mantém */
  pins: number[];
}

export type HistoryAction =
  | { type: 'apply'; op: Op }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'togglePin'; cls: number };

/** Histórico vazio sobre a solução do otimizador */
export function initialHistory(original: string[]): History {
  return { original, assign: original.slice(), past: [], future: [], pins: [] };
}

/** A op inversa de `op`, pins incluídos */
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
 * `true` se `op` é o passo que o desfazer reverteria. O reducer guarda uma cópia
 * da op, com os pins registrados, então compara-se `changes`, que a cópia
 * mantém por referência.
 */
export function isLastOp(state: History, op: Op): boolean {
  return state.past.at(-1)?.changes === op.changes;
}

/** Turmas cujo professor difere do original */
export function changedIds(assign: string[], original: string[]): number[] {
  return assign.flatMap((alias, id) => (alias !== original[id] ? [id] : []));
}

function sorted(ids: Iterable<number>): number[] {
  return [...ids].sort((a, b) => a - b);
}

/**
 * Fixa cada turma movida e desafixa a que volta ao professor original, para a
 * reotimização manter o que o usuário fez à mão. Uma turma já fixada fica fora
 * de `pinned`, então desfazer não remove um pin anterior do usuário.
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

/** Aplica as mudanças e os pins registrados na op */
function applyOp(state: History, op: Op): Pick<History, 'assign' | 'pins'> {
  const assign = state.assign.slice();
  for (const c of op.changes) assign[c.cls] = c.to;
  const pins = new Set(state.pins);
  for (const id of op.unpinned ?? []) pins.delete(id);
  for (const id of op.pinned ?? []) pins.add(id);
  return { assign, pins: sorted(pins) };
}

/**
 * Aplica, desfaz e refaz ops e alterna pins. Alternar um pin não é uma op: o
 * desfazer nunca o reverte.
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
