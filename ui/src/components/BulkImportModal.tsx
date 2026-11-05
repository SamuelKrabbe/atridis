import { useState, useRef, useEffect, type ChangeEvent, type DragEvent, type JSX } from 'react';
import {
  Box, VStack, HStack, Text, Button, Icon, Dialog, Portal, Spinner
} from '@chakra-ui/react';
import {
  UploadCloud, CheckCircle2, Circle, Layers
} from 'lucide-react';
import { useData } from '@/hooks/useData';
import { readFileAsText, parseCSV, parseSheetCSV } from '@/utils/csv';
import { toaster } from '@/components/ui/toaster-instance';
import type { Professor, Discipline, Class, Preference } from '@/types';
import { buildEligibilityFromCSV } from '@/utils/eligibility';
import {
  CLASS_COLUMNS, DISCIPLINE_COLUMNS, PREFERENCE_COLUMNS, PROFESSOR_COLUMNS,
} from '@/utils/sheetColumns';

type ImportStatus = {
  professors: boolean;
  disciplines: boolean;
  classes: boolean;
  preferences: boolean;
  eligibility: boolean;
};

/**
 * Imports several sheets at once. Each file is routed by a keyword in its name: prof, disc,
 * class or turm, pref, eligib or elegib. A file matching none is skipped.
 */
export function BulkImportModal(): JSX.Element {
  const [open, setOpen] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(false);
  const [dragging, setDragging] = useState<boolean>(false);
  const [status, setStatus] = useState<ImportStatus>({
    professors: false,
    disciplines: false,
    classes: false,
    preferences: false,
    eligibility: false,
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

    try {
      for (const file of Array.from(files)) {
        currentFile = file.name;
        const text = await readFileAsText(file);
        const name = file.name.toLowerCase();

        if (name.includes('prof')) {
          setProfessors(parseSheetCSV<Professor>(text, PROFESSOR_COLUMNS));
          newStatus.professors = true;
          importCount++;
        } else if (name.includes('disc')) {
          setDisciplines(parseSheetCSV<Discipline>(text, DISCIPLINE_COLUMNS));
          newStatus.disciplines = true;
          importCount++;
        } else if (name.includes('class') || name.includes('turm')) {
          setClasses(parseSheetCSV<Class>(text, CLASS_COLUMNS));
          newStatus.classes = true;
          importCount++;
        } else if (name.includes('pref')) {
          setPreferences(parseSheetCSV<Preference>(text, PREFERENCE_COLUMNS));
          newStatus.preferences = true;
          importCount++;
        } else if (name.includes('eligib') || name.includes('elegib')) {
          const rows = parseCSV<Record<string, unknown>>(text);
          setEligibility(buildEligibilityFromCSV(rows));
          newStatus.eligibility = true;
          importCount++;
        }
      }

      setStatus(newStatus);

      // Held open so the last checklist row is seen flipping to Loaded
      if (Object.values(newStatus).every(Boolean)) {
        closeTimer.current = window.setTimeout(() => setOpen(false), 900);
      }

      // Files are routed by filename; nothing recognised means nothing loaded.
      if (importCount === 0) {
        toaster.create({
          title: "Nenhum arquivo reconhecido",
          description: "O nome do arquivo deve conter professors, disciplines, classes, preferences ou eligibility.",
          type: "warning",
          duration: 6000,
          closable: true,
        });
      }
    } catch (error: unknown) {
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

  const checklist = [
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
        // A pending auto-close must not fire onto a dialog the user just reopened.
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
        {/* A file dropped beside the zone would have the browser open it, losing every sheet. */}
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
                  const isLoaded = status[item.key as keyof ImportStatus];
                  return (
                    <HStack as="li" key={item.key} gap={3} py={2}>
                      <Icon
                        as={isLoaded ? CheckCircle2 : Circle} boxSize={4}
                        color={isLoaded ? 'green.fg' : 'fg.subtle'}
                      />
                      <Text fontSize="sm" flex={1}>{item.label}</Text>
                      <Text fontSize="xs" fontWeight="500" color={isLoaded ? 'green.fg' : 'fg.muted'}>
                        {isLoaded ? 'Carregado' : 'Pendente'}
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
