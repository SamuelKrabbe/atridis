import { describe, expect, it } from 'vitest';
import type { SolveProgress } from '@/types/solver';
import { failedJob, formatCountdown, pendingCommand } from '@/utils/solveJob';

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

  it('holds a pause until the job reports PAUSED', () => {
    const pause = { command: 'pause', stageKey: '2' } as const;
    expect(pendingCommand(pause, ON_STAGE_2, 'RUNNING')).toBe('pause');
    expect(pendingCommand(pause, ON_STAGE_2, 'PAUSED')).toBeNull();
  });

  it('holds a resume while the job is still PAUSED', () => {
    const resume = { command: 'resume', stageKey: '2' } as const;
    expect(pendingCommand(resume, ON_STAGE_2, 'PAUSED')).toBe('resume');
    expect(pendingCommand(resume, ON_STAGE_2, 'RUNNING')).toBeNull();
  });

  it('drops a resume once the job waits for a solver slot', () => {
    const resume = { command: 'resume', stageKey: '2' } as const;
    const waiting = { slot_released: true, waiting_slot: true, seconds_left: 1800 };
    expect(pendingCommand(resume, ON_STAGE_2, 'PAUSED', waiting)).toBeNull();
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

describe('formatCountdown', () => {
  it('rounds up so the clock reads 00:00 only once time is up', () => {
    expect(formatCountdown(1800)).toBe('30:00');
    expect(formatCountdown(1661.2)).toBe('27:42');
    expect(formatCountdown(0.4)).toBe('00:01');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-3)).toBe('00:00');
  });
});
