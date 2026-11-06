import { describe, expect, it } from 'vitest';
import {
  historyReducer, initialHistory, invertOp, isLastOp, type History, type Op,
} from '@/utils/edit/history';

const ORIGINAL = ['A', 'A', 'B', 'B'];

function move(cls: number, from: string, to: string): Op {
  return { label: `${cls}: ${from} → ${to}`, changes: [{ cls, from, to }] };
}

function run(state: History, ...actions: Parameters<typeof historyReducer>[1][]): History {
  return actions.reduce(historyReducer, state);
}

describe('historyReducer', () => {
  it('pins a moved class, and undo and redo take the pin with the move', () => {
    const moved = run(initialHistory(ORIGINAL), { type: 'apply', op: move(0, 'A', 'B') });
    expect(moved.assign).toEqual(['B', 'A', 'B', 'B']);
    expect(moved.pins).toEqual([0]);

    const undone = historyReducer(moved, { type: 'undo' });
    expect(undone.assign).toEqual(ORIGINAL);
    expect(undone.pins).toEqual([]);

    const redone = historyReducer(undone, { type: 'redo' });
    expect(redone.assign).toEqual(moved.assign);
    expect(redone.pins).toEqual([0]);
  });

  it('keeps a pin set before a move when that move is undone', () => {
    const state = run(
      initialHistory(ORIGINAL),
      { type: 'togglePin', cls: 0 },
      { type: 'apply', op: move(0, 'A', 'B') },
      { type: 'undo' },
    );
    expect(state.assign).toEqual(ORIGINAL);
    expect(state.pins).toEqual([0]);
  });

  it('unpins a class moved back to its original professor, and undo pins it again', () => {
    const back = run(
      initialHistory(ORIGINAL),
      { type: 'apply', op: move(1, 'A', 'B') },
      { type: 'apply', op: move(1, 'B', 'A') },
    );
    expect(back.pins).toEqual([]);
    expect(historyReducer(back, { type: 'undo' }).pins).toEqual([1]);
  });

  it('keeps a pin the user set by hand when the class goes back to its original professor', () => {
    const back = run(
      initialHistory(ORIGINAL),
      { type: 'togglePin', cls: 0 },
      { type: 'apply', op: move(0, 'A', 'B') },
      { type: 'apply', op: move(0, 'B', 'A') },
    );
    expect(back.pins).toEqual([0]);
    expect(historyReducer(back, { type: 'undo' }).pins).toEqual([0]);
  });

  it('does not pin again on redo a class the user unpinned by hand', () => {
    const state = run(
      initialHistory(ORIGINAL),
      { type: 'apply', op: move(0, 'A', 'B') },
      { type: 'togglePin', cls: 0 },
      { type: 'undo' },
      { type: 'redo' },
    );
    expect(state.assign).toEqual(['B', 'A', 'B', 'B']);
    expect(state.pins).toEqual([]);
  });

  it('never pins what the optimizer moved', () => {
    const op: Op = { ...move(2, 'B', 'A'), byOptimizer: true };
    const state = run(initialHistory(ORIGINAL), { type: 'apply', op });
    expect(state.assign[2]).toBe('A');
    expect(state.pins).toEqual([]);
  });

  it('undoes an op saved before ops recorded their pins without touching the pins', () => {
    // Um rascunho anterior a `pinned`/`unpinned`: a turma era fixada pela própria mudança.
    const legacy: History = {
      original: ORIGINAL, assign: ['B', 'A', 'B', 'B'], past: [move(0, 'A', 'B')], future: [], pins: [0],
    };
    const undone = historyReducer(legacy, { type: 'undo' });
    expect(undone.assign).toEqual(ORIGINAL);
    expect(undone.pins).toEqual([0]);
  });

  it('drops the redo stack on a new op', () => {
    const state = run(
      initialHistory(ORIGINAL),
      { type: 'apply', op: move(0, 'A', 'B') },
      { type: 'undo' },
      { type: 'apply', op: move(3, 'B', 'A') },
    );
    expect(state.future).toEqual([]);
    expect(historyReducer(state, { type: 'redo' })).toBe(state);
  });

  it('ignores undo and redo with nothing to take', () => {
    const state = initialHistory(ORIGINAL);
    expect(historyReducer(state, { type: 'undo' })).toBe(state);
    expect(historyReducer(state, { type: 'redo' })).toBe(state);
  });
});

describe('invertOp', () => {
  it('reverses the changes and swaps the recorded pins', () => {
    const op: Op = {
      label: 'x',
      changes: [{ cls: 0, from: 'A', to: 'B' }, { cls: 1, from: 'A', to: 'C' }],
      pinned: [0],
      unpinned: [1],
    };
    expect(invertOp(op)).toEqual({
      label: 'x',
      changes: [{ cls: 1, from: 'C', to: 'A' }, { cls: 0, from: 'B', to: 'A' }],
      pinned: [1],
      unpinned: [0],
    });
  });
});

describe('isLastOp', () => {
  it('recognizes the op it was given after the reducer stored a copy', () => {
    const op = move(0, 'A', 'B');
    const state = run(initialHistory(ORIGINAL), { type: 'apply', op });
    expect(state.past.at(-1)).not.toBe(op);
    expect(isLastOp(state, op)).toBe(true);
    expect(isLastOp(run(state, { type: 'apply', op: move(1, 'A', 'B') }), op)).toBe(false);
  });
});
