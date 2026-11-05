import { describe, expect, it } from 'vitest';
import { SheetLayoutError, parseSheetCSV } from '@/utils/csv';

describe('parseSheetCSV', () => {
  it('keys each cell by its position in the layout', () => {
    expect(parseSheetCSV('x,y\n1,b\n', ['n', 's'])).toEqual([{ n: 1, s: 'b' }]);
  });

  it('refuses a header of the wrong width, in pt-BR', () => {
    expect(() => parseSheetCSV('x\n1\n', ['n', 's'])).toThrow(SheetLayoutError);
    expect(() => parseSheetCSV('x\n1\n', ['n', 's'])).toThrow(
      'O arquivo tem 1 coluna; eram esperadas 2, nesta ordem: n, s.'
    );
  });
});
