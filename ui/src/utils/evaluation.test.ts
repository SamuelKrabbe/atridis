import { describe, expect, it } from 'vitest';
import type { EvaluationResponse } from '@/types/solver';
import { availableSheets, evaluationEntries } from '@/utils/evaluation';

const reports = {
  execution_time_results: 'a\n1\n',
  global_results: 'b\n2\n',
  professors_results: 'c\n3\n',
  distribution_results: 'd\n4\n',
};

function response(solution?: string): EvaluationResponse {
  return {
    status: 'EVALUATED', metrics: '', log: [], reports,
    ...(solution === undefined ? {} : { solution: { content: solution } }),
  };
}

describe('evaluation sheets', () => {
  it('leads with the solution and leaves out the execution time', () => {
    expect(availableSheets(response('x\n1\n')).map(s => s.key)).toEqual([
      'solution', 'global_results', 'professors_results', 'distribution_results',
    ]);
  });

  it('skips the solution of a result stored before the API sent it', () => {
    expect(availableSheets(response()).map(s => s.key)).not.toContain('solution');
  });

  it('names each file by sheet and suffix, in the chosen format', async () => {
    const entries = evaluationEntries(response('x\n1\n'), 'json', 'edited');
    expect(entries.map(e => e.name)).toEqual([
      'solution_edited.json', 'global_results_edited.json',
      'professors_results_edited.json', 'distribution_results_edited.json',
    ]);
    expect(JSON.parse((await entries[0].data.text()).replace(/^\uFEFF/, ''))).toEqual([{ x: '1' }]);
  });
});
