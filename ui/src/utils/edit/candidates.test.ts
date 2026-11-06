import { describe, expect, it } from 'vitest';
import { candidatesFor, giverOutcome, takeItems } from '@/utils/edit/candidates';
import { CASES, CONTEXT, MOVES } from '@/utils/edit/formulas.fixture';
import { buildModel } from '@/utils/edit/model';
import { allStats, nTerms } from '@/utils/edit/stats';

const model = buildModel(CONTEXT);
const assign = CASES.solver.assign;
const stats = allStats(model, assign);

const moveKeys = Object.keys(MOVES).map(key => {
  const [cls, alias] = key.split('>');
  return { cls: Number(cls), alias };
});

describe('candidatesFor', () => {
  it.each(moveKeys.map(({ cls, alias }) => [`${cls}>${alias}`, cls, alias] as const))(
    'scores the move %s as the Python reference does', (key, cls, alias) => {
      const want = MOVES[key];
      const found = candidatesFor(model, assign, stats, cls).find(c => c.alias === alias)!;
      expect(found.after.total).toBe(want.total);
      expect(found.after.W).toBe(want.W);
      if (want.nCell !== null) expect(nTerms(found.after)).toBe(want.nCell);
      expect(found.fresh.map(p => p.key).sort()).toEqual([...want.fresh].sort());
      expect(giverOutcome(model, assign, stats, cls).after.total).toBe(want.giverTotal);
    },
  );

  it('offers every professor with weight except the current one, and none for a preassigned class', () => {
    model.classes.forEach(c => {
      const aliases = candidatesFor(model, assign, stats, c.id).map(x => x.alias).sort();
      const expected = c.preassigned
        ? Object.keys(c.weights).filter(alias => alias !== assign[c.id]).sort()
        : moveKeys.filter(m => m.cls === c.id).map(m => m.alias).sort();
      expect(aliases).toEqual(expected);
    });
  });

  it('orders by weight, then by the smaller increase of N_p', () => {
    for (const c of model.classes) {
      const found = candidatesFor(model, assign, stats, c.id);
      for (let i = 1; i < found.length; i++) {
        const [a, b] = [found[i - 1], found[i]];
        expect(a.weight > b.weight || (a.weight === b.weight && a.nChange <= b.nChange)).toBe(true);
      }
    }
  });
});

describe('giverOutcome', () => {
  it.each(moveKeys.map(({ cls, alias }) => [`${cls}>${alias}`, cls] as const))(
    'reports what the giver of %s starts to violate', (key, cls) => {
      const outcome = giverOutcome(model, assign, stats, cls);
      expect(outcome.fresh.map(p => p.key).sort()).toEqual([...MOVES[key].giverFresh].sort());
    },
  );
});

describe('takeItems', () => {
  it('lists the classes a professor can take, with the violations of both sides', () => {
    for (const p of model.professors) {
      const items = takeItems(model, assign, stats, p.alias);
      const expected = moveKeys.filter(m => m.alias === p.alias).map(m => m.cls).sort((a, b) => a - b);
      expect(items.map(item => item.cls).sort((a, b) => a - b)).toEqual(expected);
      for (const item of items) {
        const want = MOVES[`${item.cls}>${p.alias}`];
        expect(item.taker.total).toBe(want.total);
        const keys = item.fresh.map(f => `${f.who}:${f.key}`).sort();
        const wanted = [
          ...want.fresh.map(key => `${p.alias}:${key}`),
          ...want.giverFresh.map(key => `${item.holder}:${key}`),
        ].sort();
        expect(keys).toEqual(wanted);
      }
    }
  });

  it('puts the moves that break nothing first', () => {
    for (const p of model.professors) {
      const counts = takeItems(model, assign, stats, p.alias).map(item => item.fresh.length);
      expect(counts).toEqual([...counts].sort((a, b) => a - b));
    }
  });
});
