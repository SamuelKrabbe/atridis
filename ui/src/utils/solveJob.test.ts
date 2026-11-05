import { describe, expect, it } from 'vitest';
import type { SolveProgress } from '@/types/solver';
import { failedJob, pendingCommand } from '@/utils/solveJob';

const ON_STAGE_2 = { stage_key: '2' } as SolveProgress;

describe('pendingCommand', () => {
  it('holds a skip while its objective is still running', () => {
    expect(pendingCommand({ command: 'skip', stageKey: '2' }, ON_STAGE_2)).toBe('skip');
  });

  it('drops a skip once the solver has moved on', () => {
    expect(pendingCommand({ command: 'skip', stageKey: '1' }, ON_STAGE_2)).toBeNull();
  });

  it('holds an abort until the job ends', () => {
    expect(pendingCommand({ command: 'abort', stageKey: '1' }, ON_STAGE_2)).toBe('abort');
  });

  it('is null when nothing was issued', () => {
    expect(pendingCommand(null, ON_STAGE_2)).toBeNull();
  });
});

describe('failedJob', () => {
  it('falls back to a message of its own when the record carries none', () => {
    const { message, problems } = failedJob({ status: 'FAILED', error: null, problems: [] });
    expect(message).toMatch(/não informou o motivo/);
    expect(problems).toBeNull();
  });

  it('keeps the solver message and the core', () => {
    const core = [{
      code: 'R3', problem: 'p', fix: 'f', message: 'm',
      targets: [{ sheet: 'professors' as const, line: 2, column: null, row_key: null, col_key: null }],
    }];
    const { message, problems } = failedJob({ status: 'FAILED', error: 'Inviável.', problems: core });
    expect(message).toBe('Inviável.');
    expect(problems).toEqual(core);
  });
});
