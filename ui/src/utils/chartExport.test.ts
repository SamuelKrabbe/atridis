import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectCharts, layoutLegend, type ChartsExporter } from '@/utils/chartExport';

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

describe('collectCharts', () => {
  const file = { name: 'histogram_a.png', data: new Blob() };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the charts to mount and draw before collecting', async () => {
    vi.useFakeTimers();
    const charts: { current: ChartsExporter | null } = { current: null };
    let drawn = false;
    const collect = vi.fn(async () => [file]);

    const pending = collectCharts(charts, 'png');
    await vi.advanceTimersByTimeAsync(300);
    charts.current = { ready: () => drawn, collect };
    await vi.advanceTimersByTimeAsync(300);
    expect(collect).not.toHaveBeenCalled();

    drawn = true;
    await vi.advanceTimersByTimeAsync(100);
    await expect(pending).resolves.toEqual([file]);
    expect(collect).toHaveBeenCalledWith('png');
  });

  it('gives up with a pt-BR message when the charts never draw', async () => {
    vi.useFakeTimers();
    const pending = collectCharts({ current: null }, 'svg');
    const outcome = expect(pending).rejects.toThrow('Os gráficos não terminaram de desenhar.');
    await vi.advanceTimersByTimeAsync(11_000);
    await outcome;
  });
});
