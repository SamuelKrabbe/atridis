import {
  useRef, useState, type ChangeEvent, type Dispatch, type JSX, type ReactNode,
  type SetStateAction,
} from 'react';
import {
  Box, Button, Checkbox, Dialog, HStack, IconButton, Input, Portal, Separator, Tabs, Text,
  VStack,
} from '@chakra-ui/react';
import { Download, Plus, RotateCcw, Settings, Trash2, Upload } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { toaster } from '@/components/ui/toaster-instance';
import { Tooltip } from '@/components/ui/tooltip';
import { FIELD_WIDTH, NumberField } from '@/components/NumberField';
import { readFileAsText } from '@/utils/csv';
import { downloadText, timestamp } from '@/utils/solverResult';
import { DEFAULTS } from '@/utils/defaults';
import {
  DEFAULT_CATEGORIES, categoriesToCSV, categoryCodeError, defaultExcludedCategories,
  normalizeCategory, parseCategoriesCSV, sameCategories, sameCodeSet, type CategoryDefinition,
} from '@/utils/professorCategories';
import {
  STAGES, formatDuration, isStageTimes, sameStageTimes, totalTime, withStageTime,
  type StageTimes,
} from '@/utils/stages';

/** A tab of the settings dialog */
export type SettingsTab = 'categories' | 'stageTimes';

const TAB_ORDER: SettingsTab[] = ['categories', 'stageTimes'];

function normalized(definitions: CategoryDefinition[]): CategoryDefinition[] {
  return definitions.map(d => ({
    code: normalizeCategory(d.code),
    name: d.name.trim(),
    excludedByDefault: d.excludedByDefault,
  }));
}

function TabDescription({ children }: { children: ReactNode }): JSX.Element {
  return <Text fontSize="sm" color="fg.muted" mb={4}>{children}</Text>;
}

type CategoriesPanelProps = {
  draft: CategoryDefinition[];
  setDraft: Dispatch<SetStateAction<CategoryDefinition[]>>;
  errors: (string | null)[];
};

function CategoriesPanel({ draft, setDraft, errors }: CategoriesPanelProps): JSX.Element {
  const fileRef = useRef<HTMLInputElement>(null);

  const update = (index: number, change: Partial<CategoryDefinition>): void => {
    setDraft(rows => rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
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
        title: `Não foi possível importar ${file.name}`,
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
    <>
      <TabDescription>
        Os códigos correspondem à coluna Categoria da planilha de professores, ignorando
        maiúsculas e espaços.
      </TabDescription>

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
        <Button
          size="sm"
          variant="outline"
          disabled={errors.some(error => error !== null)}
          onClick={handleExport}
        >
          <Download /> Exportar CSV
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept=".csv"
          style={{ display: 'none' }}
          onChange={handleImport}
        />
      </HStack>
    </>
  );
}

type StageTimesPanelProps = {
  draft: StageTimes;
  setDraft: Dispatch<SetStateAction<StageTimes>>;
};

function StageTimesPanel({ draft, setDraft }: StageTimesPanelProps): JSX.Element {
  return (
    <>
      <TabDescription>
        Tempo máximo que cada etapa da otimização recebe quando o Atridis é aberto em uma nova
        aba. O tempo que uma etapa não usa passa para as seguintes.
      </TabDescription>

      <HStack justify="flex-end" pb={1}>
        <Text
          fontSize="xs" fontFamily="mono" color="fg.muted" textAlign="right" w={FIELD_WIDTH}
        >
          Tempo máximo [s]
        </Text>
      </HStack>
      <VStack align="stretch" gap={0}>
        {STAGES.map((stage, index) => (
          <HStack key={stage.label} justify="space-between" py={1.5} gap={4}>
            <Text fontSize="sm">{stage.label}</Text>
            <NumberField
              aria-label={`Tempo máximo: ${stage.label}`}
              value={draft[index]}
              onChange={(time) => setDraft(times => withStageTime(times, index, time))}
              min={1}
              step={1}
            />
          </HStack>
        ))}
      </VStack>

      <Separator my={3} />
      <Text fontSize="sm" color="fg.muted">
        Total:{' '}
        <Text as="span" fontWeight="600" color="fg">
          {isStageTimes(draft) ? formatDuration(totalTime(draft)) : '—'}
        </Text>
        {sameStageTimes(draft, DEFAULTS.stageTimes) && ' · padrão do sistema'}
      </Text>
    </>
  );
}

// A red dot on a tab whose draft blocks Salvar, which would otherwise be
// greyed out by a field on a tab nobody is looking at.
function TabLabel({ children, invalid }: { children: ReactNode; invalid: boolean }): JSX.Element {
  return (
    <HStack gap={1.5}>
      {children}
      {invalid && <Box w="6px" h="6px" borderRadius="full" bg="fg.error" />}
    </HStack>
  );
}

// Only on open: Ark keeps a closing panel on screen until its animation ends,
// and one that already ran never ends again, so both panels would stay up.
function enterAnimation(from: 'left' | 'right') {
  return {
    _open: {
      animationName: `fade-in, slide-from-${from}`,
      animationDuration: 'moderate',
      animationTimingFunction: 'ease-out',
      _motionReduce: { animationName: 'none' },
    },
  } as const;
}

type SettingsFormProps = {
  tab: SettingsTab;
  onTabChange: (tab: SettingsTab) => void;
  onClose: () => void;
};

// Mounted afresh on every opening, so the drafts start from what is saved and
// an import or a half-typed value never reaches the rest of the app unsaved.
function SettingsForm({ tab, onTabChange, onClose }: SettingsFormProps): JSX.Element {
  const {
    categories, setCategories, setExcludedCategories,
    setSavedStageTimes, defaultStageTimes, setStageTimes,
  } = useData();
  const [categoryDraft, setCategoryDraft] = useState<CategoryDefinition[]>(categories);
  const [timesDraft, setTimesDraft] = useState<StageTimes>(defaultStageTimes);

  const [enterFrom, setEnterFrom] = useState<'left' | 'right'>('right');
  const changeTab = (next: SettingsTab): void => {
    setEnterFrom(TAB_ORDER.indexOf(next) > TAB_ORDER.indexOf(tab) ? 'right' : 'left');
    onTabChange(next);
  };

  const atSystemDefault: boolean = tab === 'categories'
    ? sameCategories(normalized(categoryDraft), DEFAULT_CATEGORIES)
    : sameStageTimes(timesDraft, DEFAULTS.stageTimes);
  const restoreSystemDefault = (): void => {
    if (tab === 'categories') setCategoryDraft(DEFAULT_CATEGORIES);
    else setTimesDraft(DEFAULTS.stageTimes);
  };

  const categoryErrors: (string | null)[] =
    categoryDraft.map((_, index) => categoryCodeError(categoryDraft, index));
  const categoriesInvalid: boolean = categoryErrors.some(error => error !== null);
  const timesInvalid: boolean = !isStageTimes(timesDraft);

  const handleSave = (): void => {
    const savedCategories = normalized(categoryDraft);
    const nextExcluded = defaultExcludedCategories(savedCategories);
    // Only a changed default overrides what Solver Setup has set, here and below.
    if (!sameCodeSet(defaultExcludedCategories(categories), nextExcluded)) {
      setExcludedCategories(nextExcluded);
    }
    setCategories(savedCategories);

    if (!sameStageTimes(defaultStageTimes, timesDraft)) setStageTimes(timesDraft);
    setSavedStageTimes(sameStageTimes(timesDraft, DEFAULTS.stageTimes) ? null : timesDraft);
    onClose();
  };

  return (
    <>
      <Dialog.Header mb={2} flexDir="column" alignItems="start" gap={1}>
        <Dialog.Title fontSize="lg" fontWeight="bold">Configurações</Dialog.Title>
        <Text fontSize="sm" color="fg.muted">
          Ficam guardadas neste navegador. Salvar um padrão alterado também o aplica à
          configuração do otimizador.
        </Text>
      </Dialog.Header>

      <Dialog.Body>
        <Tabs.Root
          value={tab}
          onValueChange={(details) => changeTab(details.value as SettingsTab)}
          variant="plain"
          size="sm"
        >
          {/* The palette stops at the list, so the panels keep their neutral controls. */}
          <Tabs.List
            colorPalette="brand" w="100%" mb={4} borderBottomWidth="1px" borderColor="border"
          >
            <Tabs.Trigger value="categories">
              <TabLabel invalid={categoriesInvalid}>Categorias de professores</TabLabel>
            </Tabs.Trigger>
            <Tabs.Trigger value="stageTimes">
              <TabLabel invalid={timesInvalid}>Tempo das etapas</TabLabel>
            </Tabs.Trigger>
            {/* Ark sets only the left edge inline, so the bar can sit on the list's border. */}
            <Tabs.Indicator
              h="2px" bottom="-1px" bg="colorPalette.solid" borderRadius="full" shadow="none"
            />
          </Tabs.List>
          {/* As tall as the taller panel, so the dialog keeps its size as they swap. */}
          <Box minH="345px">
            <Tabs.Content value="categories" {...enterAnimation(enterFrom)}>
              <CategoriesPanel
                draft={categoryDraft}
                setDraft={setCategoryDraft}
                errors={categoryErrors}
              />
            </Tabs.Content>
            <Tabs.Content value="stageTimes" {...enterAnimation(enterFrom)}>
              <StageTimesPanel draft={timesDraft} setDraft={setTimesDraft} />
            </Tabs.Content>
          </Box>
        </Tabs.Root>
      </Dialog.Body>

      <Dialog.Footer mt={6} gap={2} justifyContent="space-between" flexWrap="wrap">
        <Button size="sm" variant="ghost" disabled={atSystemDefault} onClick={restoreSystemDefault}>
          <RotateCcw /> Restaurar padrão do sistema
        </Button>
        <HStack gap={2}>
          <Button variant="outline" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            colorPalette="brand"
            size="sm"
            disabled={categoriesInvalid || timesInvalid}
            onClick={handleSave}
          >
            Salvar
          </Button>
        </HStack>
      </Dialog.Footer>
    </>
  );
}

interface SettingsDialogProps {
  /** Tab the dialog is open on, or null while it is closed */
  openTab: SettingsTab | null;
  onOpenTabChange: (tab: SettingsTab | null) => void;
}

/**
 * The settings gear and the dialog behind it, holding what this browser starts
 * every tab with: the professor categories and the stage budgets
 *
 * Controlled, so a page can open it on the tab that concerns it.
 */
export function SettingsDialog({ openTab, onOpenTabChange }: SettingsDialogProps): JSX.Element {
  return (
    <Dialog.Root
      open={openTab !== null} placement="center"
      onOpenChange={(details) => onOpenTabChange(details.open ? openTab ?? 'categories' : null)}
      lazyMount
      unmountOnExit
    >
      <Tooltip content="Configurações" contentProps={{ fontSize: 'xs' }}>
        <Dialog.Trigger asChild>
          <IconButton aria-label="Configurações" size="sm" variant="ghost">
            <Settings />
          </IconButton>
        </Dialog.Trigger>
      </Tooltip>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content maxW="640px" bg="bg.panel" p={6} borderRadius="lg">
            <SettingsForm
              tab={openTab ?? 'categories'}
              onTabChange={onOpenTabChange}
              onClose={() => onOpenTabChange(null)}
            />
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
