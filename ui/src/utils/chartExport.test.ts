import { describe, expect, it } from 'vitest';
import { layoutLegend } from '@/utils/chartExport';

const entry = (name: string) => ({ name, color: '#000000' });

describe('layoutLegend', () => {
  it('keeps full names on one row when they fit', () => {
    const slots = layoutLegend([entry('Manual'), entry('Otimizada')], 640);
    expect(slots.map(slot => slot.row)).toEqual([0, 0]);
    expect(slots.map(slot => slot.name)).toEqual(['Manual', 'Otimizada']);
  });

  it('wraps the entry that would run past the width, without shortening it', () => {
    const name = 'solution_OPTIMAL_2026_10_08_18_28_28';
    const slots = layoutLegend([entry(`${name}_a`), entry(`${name}_b`), entry(`${name}_c`)], 540);
    expect(slots.map(slot => slot.row)).toEqual([0, 0, 1]);
    expect(slots[2].x).toBe(slots[0].x);
    expect(slots.map(slot => slot.name.includes('…'))).toEqual([false, false, false]);
  });

  it('opens a new row where an entry asks for one', () => {
    const slots = layoutLegend([entry('A'), { ...entry('Chave'), startsRow: true }], 640);
    expect(slots.map(slot => slot.row)).toEqual([0, 1]);
  });

  it('shortens only a name too long for a row of its own', () => {
    const [slot] = layoutLegend([entry('x'.repeat(200))], 300);
    expect(slot.name).toContain('…');
    expect(slot.name.length * 6).toBeLessThan(300);
  });
});
