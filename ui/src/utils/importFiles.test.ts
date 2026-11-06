import { describe, expect, it } from 'vitest';
import { classifyImportFile } from '@/utils/importFiles';

describe('classifyImportFile', () => {
  it.each([
    ['professores.csv', 'professors'],
    ['Disciplinas_2026.CSV', 'disciplines'],
    ['turmas.csv', 'classes'],
    ['classes.csv', 'classes'],
    ['preferências.csv', 'preferences'],
    ['preferencias.csv', 'preferences'],
    ['elegibilidade.csv', 'eligibility'],
    ['eligibility.csv', 'eligibility'],
  ])('reads %s as %s', (name, sheet) => {
    expect(classifyImportFile(name)).toBe(sheet);
  });

  it('refuses a name that fits no sheet or more than one', () => {
    expect(classifyImportFile('dados.csv')).toBeNull();
    expect(classifyImportFile('professores_preferencias.csv')).toBeNull();
  });
});
