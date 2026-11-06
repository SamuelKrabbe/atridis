import { useState, useRef, useEffect, type ChangeEvent, type DragEvent, type JSX } from 'react';
import {
  Box, VStack, HStack, Text, Button, Icon, Dialog, Portal, Spinner
} from '@chakra-ui/react';
import {
  UploadCloud, CheckCircle2, Circle, Layers, XCircle
} from 'lucide-react';
import { useData } from '@/hooks/useData';
import { readFileAsText, parseSheetCSV } from '@/utils/csv';
import { toaster } from '@/components/ui/toaster-instance';
import type { Professor, Discipline, Class, Preference } from '@/types';
import { parseEligibilityCSV } from '@/utils/eligibility';
import { classifyImportFile, type SheetKey } from '@/utils/importFiles';
import {
  CLASS_COLUMNS, DISCIPLINE_COLUMNS, PREFERENCE_COLUMNS, PROFESSOR_COLUMNS,
} from '@/utils/sheetColumns';

type ImportStatus = Record<SheetKey, 'pending' | 'loaded' | 'failed'>;

/**
 * Importa várias planilhas de uma vez. A planilha de cada arquivo sai de uma palavra do
 * nome (ver `classifyImportFile`); os demais são ignorados.
 */
export function BulkImportModal(): JSX.Element {
  const [open, setOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [dragging, setDragging] = useState<boolean>(false);
  const [status, setStatus] = useState<ImportStatus>({
    professors: 'pending',
    disciplines: 'pending',
    classes: 'pending',
    preferences: 'pending',
    eligibility: 'pending',
  });

  const {
    setProfessors,
    setDisciplines,
    setClasses,
    setPreferences,
    setEligibility,
  } = useData();

  const fileRef = useRef<HTMLInputElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  const importFiles = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return;

    setLoading(true);
    const newStatus = { ...status };
    let importCount = 0;
    let currentFile = '';
    let currentSheet: SheetKey | null = null;

    try {
      for (const file of Array.from(files)) {
        currentFile = file.name;
        currentSheet = classifyImportFile(file.name);
        if (currentSheet === null) continue;
        const text = await readFileAsText(file);

        switch (currentSheet) {
          case 'professors':
            setProfessors(parseSheetCSV<Professor>(text, PROFESSOR_COLUMNS));
            break;
          case 'disciplines':
            setDisciplines(parseSheetCSV<Discipline>(text, DISCIPLINE_COLUMNS));
            break;
          case 'classes':
            setClasses(parseSheetCSV<Class>(text, CLASS_COLUMNS));
            break;
          case 'preferences':
            setPreferences(parseSheetCSV<Preference>(text, PREFERENCE_COLUMNS));
            break;
          case 'eligibility':
            setEligibility(parseEligibilityCSV(text));
            break;
        }
        newStatus[currentSheet] = 'loaded';
        importCount++;
      }

      setStatus(newStatus);

      // Espera a última linha da lista mostrar Carregado antes de fechar
      if (Object.values(newStatus).every(state => state === 'loaded')) {
        closeTimer.current = window.setTimeout(() => setOpen(false), 900);
      }

      if (importCount === 0) {
        toaster.create({
          title: "Nenhum arquivo reconhecido",
          description: "O nome de cada arquivo deve indicar a planilha: professores, disciplinas, turmas, preferências ou elegibilidade.",
          type: "warning",
          duration: 6000,
          closable: true,
        });
      }
    } catch (error: unknown) {
      if (currentSheet !== null) newStatus[currentSheet] = 'failed';
      setStatus(newStatus);
      toaster.create({
        title: "Erro na importação",
        description: `${currentFile}: ${
          error instanceof Error ? error.message : 'não foi possível ler o arquivo.'
        } Os arquivos seguintes não foram importados.`,
        type: "error",
        duration: 5000,
        closable: true,
      });
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>): void => void importFiles(e.target.files);
  const onDrop = (e: DragEvent): void => {
    e.preventDefault();
    setDragging(false);
    if (!loading) void importFiles(e.dataTransfer.files);
  };

  const checklist: { key: SheetKey; label: string }[] = [
    { key: 'professors', label: 'Professores' },
    { key: 'disciplines', label: 'Disciplinas' },
    { key: 'classes', label: 'Turmas' },
    { key: 'preferences', label: 'Preferências' },
    { key: 'eligibility', label: 'Matriz de elegibilidade' },
  ];

  return (
    <Dialog.Root
      open={open} placement="center"
      onOpenChange={(e) => {
        // Senão o fechamento automático pendente fecharia o diálogo recém-reaberto.
        window.clearTimeout(closeTimer.current);
        setOpen(e.open);
      }}
    >
      <Dialog.Trigger asChild>
        <Button
          w="100%" borderRadius="full" colorPalette="brand" variant="subtle" disabled={loading}
          bg="brand.muted" color="fg" _hover={{ bg: 'brand.emphasized' }}
        >
          {loading ? (
            <>
              <Spinner size="sm" />
              <Text as="span">Lendo os arquivos...</Text>
            </>
          ) : (
            <>
              <Icon as={Layers} boxSize={4} />
              <Text as="span">Importar tudo</Text>
            </>
          )}
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        {/* Soltar fora da zona faz o navegador abrir o arquivo, e todas as planilhas se perdem. */}
        <Dialog.Positioner onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
          <Dialog.Content maxW="560px" bg="bg.panel" p={6} borderRadius="xl">
            <Dialog.Header p={0} mb={5} flexDir="column" alignItems="start" gap={1}>
              <Dialog.Title fontSize="lg" fontWeight="600">Importar tudo</Dialog.Title>
              <Dialog.Description fontSize="sm" color="fg.muted">
                Selecione as cinco planilhas de entrada, em formato CSV.
              </Dialog.Description>
            </Dialog.Header>

            <Dialog.Body p={0}>
              <Box
                border="1px dashed" borderRadius="lg" p={6} textAlign="center" mb={5}
                borderColor={dragging ? 'brand.solid' : 'border.emphasized'}
                bg={dragging ? 'brand.subtle' : 'bg.subtle'}
                transition="background 0.15s, border-color 0.15s"
                cursor={loading ? 'not-allowed' : 'pointer'}
                onClick={() => !loading && fileRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); if (!loading) setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                <input
                  ref={fileRef} type="file" accept=".csv" multiple disabled={loading}
                  style={{ display: 'none' }} onChange={onPick}
                />
                {loading ? (
                  <Spinner size="lg" color="brand.solid" mx="auto" mb={3} display="block" />
                ) : (
                  <Icon as={UploadCloud} boxSize={8} color="brand.solid" mx="auto" mb={3} />
                )}
                <Text fontSize="sm" fontWeight="500" mb={3}>
                  {loading ? 'Lendo os arquivos…' : 'Arraste os arquivos para esta área'}
                </Text>
                <Button
                  size="sm" variant="outline" disabled={loading}
                  onClick={(e) => { e.stopPropagation(); fileRef.current?.click(); }}
                >
                  Escolher arquivos
                </Button>
              </Box>

              <VStack as="ul" align="stretch" gap={0} listStyleType="none" aria-live="polite">
                {checklist.map((item) => {
                  const state = status[item.key];
                  const isLoaded = state === 'loaded';
                  const isFailed = state === 'failed';
                  return (
                    <HStack as="li" key={item.key} gap={3} py={2}>
                      <Icon
                        as={isLoaded ? CheckCircle2 : isFailed ? XCircle : Circle} boxSize={4}
                        color={isLoaded ? 'green.fg' : isFailed ? 'red.fg' : 'fg.subtle'}
                      />
                      <Text fontSize="sm" flex={1}>{item.label}</Text>
                      <Text
                        fontSize="xs" fontWeight="500"
                        color={isLoaded ? 'green.fg' : isFailed ? 'red.fg' : 'fg.muted'}
                      >
                        {isLoaded ? 'Carregado' : isFailed ? 'Com erro' : 'Pendente'}
                      </Text>
                    </HStack>
                  );
                })}
              </VStack>
            </Dialog.Body>

            <Dialog.Footer p={0} mt={5}>
              <Button variant="ghost" size="sm" disabled={loading} onClick={() => setOpen(false)}>
                Fechar
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
