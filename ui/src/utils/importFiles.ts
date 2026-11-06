/** Planilhas de entrada que "Importar tudo" reconhece */
export type SheetKey = 'professors' | 'disciplines' | 'classes' | 'preferences' | 'eligibility';

// Radicais em português e em inglês, comparados sem acento e sem caixa.
const STEMS: Record<SheetKey, readonly string[]> = {
  professors: ['prof'],
  disciplines: ['disc'],
  classes: ['class', 'turm'],
  preferences: ['pref'],
  eligibility: ['eligib', 'elegib'],
};

/**
 * Planilha que o nome do arquivo indica, ou null se não indicar nenhuma ou indicar
 * mais de uma: "professores_preferencias.csv" não diz qual das duas é.
 */
export function classifyImportFile(fileName: string): SheetKey | null {
  const name = fileName.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const hits = (Object.keys(STEMS) as SheetKey[]).filter(sheet =>
    STEMS[sheet].some(stem => name.includes(stem))
  );
  return hits.length === 1 ? hits[0] : null;
}
