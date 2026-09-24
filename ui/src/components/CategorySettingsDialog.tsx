import { useRef, useState, type ChangeEvent, type JSX } from 'react';
import {
  Box, Button, Checkbox, Dialog, HStack, IconButton, Input, Portal, Text, VStack,
} from '@chakra-ui/react';
import { Download, Plus, RotateCcw, Settings, Trash2, Upload } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { toaster } from '@/components/ui/toaster-instance';
import { Tooltip } from '@/components/ui/tooltip';
import { readFileAsText } from '@/utils/csv';
import { downloadText, timestamp } from '@/utils/solverResult';
import {
  DEFAULT_CATEGORIES, categoriesToCSV, categoryCodeError, defaultExcludedCategories,
  normalizeCategory, parseCategoriesCSV, type CategoryDefinition,
} from '@/utils/professorCategories';

function normalized(definitions: CategoryDefinition[]): CategoryDefinition[] {
  return definitions.map(d => ({
    code: normalizeCategory(d.code),
    name: d.name.trim(),
    excludedByDefault: d.excludedByDefault,
  }));
}

function sameCodes(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every(code => b.includes(code));
}

/**
 * The settings gear and the dialog behind it, where the professor categories
 * are named and given their default exclusion
 *
 * Edits stay in a draft until saved, so an import or a half-typed code never
 * reaches Solver Setup.
 */
export function CategorySettingsDialog(): JSX.Element {
  const { categories, setCategories, setExcludedCategories } = useData();
  const [open, setOpen] = useState<boolean>(false);
  const [draft, setDraft] = useState<CategoryDefinition[]>(categories);
  const fileRef = useRef<HTMLInputElement>(null);

  const errors: (string | null)[] = draft.map((_, index) => categoryCodeError(draft, index));
  const invalid: boolean = errors.some(error => error !== null);

  const update = (index: number, change: Partial<CategoryDefinition>): void => {
    setDraft(rows => rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  };

  const handleOpenChange = (next: boolean): void => {
    if (next) setDraft(categories);
    setOpen(next);
  };

  const handleSave = (): void => {
    const saved = normalized(draft);
    const nextDefaults = defaultExcludedCategories(saved);
    // Only a changed default overrides what Solver Setup has selected.
    if (!sameCodes(defaultExcludedCategories(categories), nextDefaults)) {
      setExcludedCategories(nextDefaults);
    }
    setCategories(saved);
    setOpen(false);
  };

  const handleExport = (): void => {
    downloadText(
      categoriesToCSV(normalized(draft)),
      `professor_categories_${timestamp()}.csv`,
      'text/csv;charset=utf-8;'
    );
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setDraft(parseCategoriesCSV(await readFileAsText(file)));
    } catch (error: unknown) {
      toaster.create({
        title: `Could not import ${file.name}`,
        description: error instanceof Error ? error.message : 'Não foi possível ler o arquivo.',
        type: 'error',
        duration: 8000,
        closable: true,
      });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(details) => handleOpenChange(details.open)}>
      <Tooltip content="Categorias de professores" contentProps={{ fontSize: 'xs' }}>
        <Dialog.Trigger asChild>
          <IconButton aria-label="Configuração das categorias de professores" size="sm" variant="ghost">
            <Settings />
          </IconButton>
        </Dialog.Trigger>
      </Tooltip>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content maxW="640px" bg="bg.panel" p={6} borderRadius="lg">
            <Dialog.Header mb={2} flexDir="column" alignItems="start" gap={1}>
              <Dialog.Title fontSize="lg" fontWeight="bold">
                Categorias de professores
              </Dialog.Title>
              <Text fontSize="sm" color="fg.muted">
                Os códigos correspondem à coluna Categoria da planilha de professores,
                ignorando maiúsculas e espaços. Ficam guardados neste navegador. Salvar uma
                alteração nos padrões também a aplica à configuração do otimizador.
              </Text>
            </Dialog.Header>

            <Dialog.Body>
              <HStack px={1} pb={2} gap={3} fontSize="xs" color="fg.muted" fontFamily="mono">
                <Text w="90px">Código</Text>
                <Text flex={1}>Nome</Text>
                <Text w="150px">Excluída por padrão</Text>
                <Box w="32px" />
              </HStack>

              <VStack align="stretch" gap={2} maxH="50vh" overflowY="auto">
                {draft.length === 0 && (
                  <Text fontSize="sm" color="fg.muted" py={3}>
                    Nenhuma categoria: cada código aparece como ele mesmo e nenhum é excluído por padrão.
                  </Text>
                )}
                {draft.map((row, index) => (
                  <Box key={index}>
                    <HStack gap={3} px={1}>
                      <Input
                        w="90px"
                        size="sm"
                        fontFamily="mono"
                        value={row.code}
                        aria-invalid={errors[index] !== null}
                        onChange={(e) => update(index, { code: e.target.value })}
                      />
                      <Input
                        flex={1}
                        size="sm"
                        value={row.name}
                        placeholder={normalizeCategory(row.code) || 'Nome'}
                        onChange={(e) => update(index, { name: e.target.value })}
                      />
                      <Box w="150px">
                        <Checkbox.Root
                          size="sm"
                          checked={row.excludedByDefault}
                          onCheckedChange={(details) =>
                            update(index, { excludedByDefault: details.checked === true })}
                        >
                          <Checkbox.HiddenInput />
                          <Checkbox.Control />
                        </Checkbox.Root>
                      </Box>
                      <IconButton
                        aria-label={`Remover a categoria ${row.code}`}
                        size="sm"
                        variant="ghost"
                        onClick={() => setDraft(rows => rows.filter((_, i) => i !== index))}
                      >
                        <Trash2 />
                      </IconButton>
                    </HStack>
                    {errors[index] && (
                      <Text fontSize="xs" color="fg.error" px={1} pt={1}>
                        {errors[index]}
                      </Text>
                    )}
                  </Box>
                ))}
              </VStack>

              <HStack mt={4} gap={2} flexWrap="wrap">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDraft(rows => [
                    ...rows, { code: '', name: '', excludedByDefault: false },
                  ])}
                >
                  <Plus /> Adicionar categoria
                </Button>
                <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
                  <Upload /> Importar CSV
                </Button>
                <Button size="sm" variant="outline" disabled={invalid} onClick={handleExport}>
                  <Download /> Exportar CSV
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDraft(DEFAULT_CATEGORIES)}>
                  <RotateCcw /> Restaurar padrão
                </Button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv"
                  style={{ display: 'none' }}
                  onChange={handleImport}
                />
              </HStack>
            </Dialog.Body>

            <Dialog.Footer mt={6} gap={2}>
              <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
                Cancelar
              </Button>
              <Button colorPalette="blue" size="sm" disabled={invalid} onClick={handleSave}>
                Salvar
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
