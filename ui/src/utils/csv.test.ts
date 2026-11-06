import { describe, expect, it } from 'vitest';
import { EncodingError, SheetLayoutError, decodeUtf8, parseSheetCSV } from '@/utils/csv';
import { DISCIPLINE_COLUMNS, PROFESSOR_COLUMNS } from '@/utils/sheetColumns';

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

  it('keeps leading zeros in text columns and types the numeric ones', () => {
    const rows = parseSheetCSV<Record<string, unknown>>(
      'a,b,c\nAlgoritmos,007,60\n', DISCIPLINE_COLUMNS,
    );
    expect(rows).toEqual([{ Nome: 'Algoritmos', 'Abreviação': '007', CH: 60 }]);
  });

  it('reads an empty text cell as null and a missing cell as null', () => {
    const header = PROFESSOR_COLUMNS.join(',');
    const rows = parseSheetCSV<Record<string, unknown>>(`${header}\nAna,,Q\n`, PROFESSOR_COLUMNS);
    expect(rows[0]['Abreviação']).toBeNull();
    expect(rows[0]['Categoria']).toBe('Q');
    expect(rows[0]['Ativo semestre 1']).toBeNull();
  });
});

describe('decodeUtf8', () => {
  it('decodes UTF-8 and drops the BOM', () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('Abreviação')]);
    expect(decodeUtf8(bytes)).toBe('Abreviação');
  });

  it('refuses Latin-1 bytes instead of guessing', () => {
    const latin1 = new Uint8Array([0x41, 0x62, 0x72, 0x65, 0x76, 0x69, 0x61, 0xe7, 0xe3, 0x6f]);
    expect(() => decodeUtf8(latin1)).toThrow(EncodingError);
    expect(() => decodeUtf8(latin1)).toThrow('O arquivo não está em UTF-8');
  });
});
