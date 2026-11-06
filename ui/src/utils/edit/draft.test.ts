import { beforeEach, describe, expect, it, vi } from 'vitest';
import { discardDraft, draftSummary, readDraft, saveDraft } from '@/utils/edit/draft';
import { historyReducer, initialHistory, type History } from '@/utils/edit/history';

const ALIASES = new Set(['A', 'B']);
const ORIGINAL = ['A', 'A', 'B'];
const WEIGHTS: Record<string, number>[] = [{ A: 2, B: 1 }, { A: 1 }, { B: 3 }];

function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() { return items.size; },
    clear: () => items.clear(),
    getItem: key => items.get(key) ?? null,
    key: index => [...items.keys()][index] ?? null,
    removeItem: key => { items.delete(key); },
    setItem: (key, value) => { items.set(key, value); },
  };
}

function edited(): History {
  return historyReducer(initialHistory(ORIGINAL), {
    type: 'apply', op: { label: 'x', changes: [{ cls: 0, from: 'A', to: 'B' }] },
  });
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('readDraft', () => {
  it('restores what saveDraft wrote', () => {
    expect(saveDraft('job', edited())).toBe(true);
    const { draft, discarded } = readDraft('job', WEIGHTS, ALIASES);
    expect(discarded).toBe(false);
    expect(draft?.assign).toEqual(['B', 'A', 'B']);
    expect(draft?.pins).toEqual([0]);
  });

  it('finds nothing, and discards nothing, when no draft was saved', () => {
    expect(readDraft('job', WEIGHTS, ALIASES)).toEqual({ draft: null, discarded: false });
  });

  it('discards and reports a draft that no longer fits the instance', () => {
    saveDraft('job', edited());
    expect(readDraft('job', [...WEIGHTS, { A: 1 }], ALIASES)).toEqual({ draft: null, discarded: true });
    expect(sessionStorage.getItem('edit_draft_job')).toBeNull();
  });

  it('discards a draft naming a professor the instance does not have', () => {
    saveDraft('job', edited());
    expect(readDraft('job', WEIGHTS, new Set(['A'])).discarded).toBe(true);
  });

  it('discards a draft giving a class to a professor with no W_cp for it', () => {
    saveDraft('job', edited());
    const noWeightForB = [{ A: 2 }, ...WEIGHTS.slice(1)];
    expect(readDraft('job', noWeightForB, ALIASES).discarded).toBe(true);
  });

  it('discards a draft that pins a class twice', () => {
    sessionStorage.setItem('edit_draft_job', JSON.stringify({
      assign: ORIGINAL, past: [], future: [], pins: [1, 1],
    }));
    expect(readDraft('job', WEIGHTS, ALIASES).discarded).toBe(true);
  });

  it('discards a draft that is not JSON', () => {
    sessionStorage.setItem('edit_draft_job', '{');
    expect(readDraft('job', WEIGHTS, ALIASES).discarded).toBe(true);
  });

  it('accepts ops saved before they recorded their pins', () => {
    sessionStorage.setItem('edit_draft_job', JSON.stringify({
      assign: ['B', 'A', 'B'], past: [{ label: 'x', changes: [{ cls: 0, from: 'A', to: 'B' }] }],
      future: [], pins: [0], changed: 1,
    }));
    expect(readDraft('job', WEIGHTS, ALIASES).draft).not.toBeNull();
  });
});

describe('saveDraft and draftSummary', () => {
  it('clears the draft once nothing is left to undo, redo or keep pinned', () => {
    saveDraft('job', edited());
    saveDraft('job', initialHistory(ORIGINAL));
    expect(sessionStorage.getItem('edit_draft_job')).toBeNull();
    expect(draftSummary('job')).toBeNull();
  });

  it('counts the moved classes', () => {
    saveDraft('job', edited());
    expect(draftSummary('job')).toEqual({ changed: 1 });
  });

  it('still reports a draft whose only work is undone steps', () => {
    saveDraft('job', historyReducer(edited(), { type: 'undo' }));
    expect(draftSummary('job')).toEqual({ changed: 0 });
  });

  it('discards the summary with the draft', () => {
    saveDraft('job', edited());
    discardDraft('job');
    expect(draftSummary('job')).toBeNull();
  });

  it('summarizes without reading the draft', () => {
    saveDraft('job', edited());
    const getItem = vi.spyOn(sessionStorage, 'getItem');
    draftSummary('job');
    expect(getItem).not.toHaveBeenCalledWith('edit_draft_job');
  });

  it('says the draft was not kept when the browser refuses the write', () => {
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(saveDraft('job', edited())).toBe(false);
  });
});
