import { useState, useRef, useEffect, type ChangeEvent, type JSX } from 'react';
import {
  Box, VStack, HStack, Text, Button, Icon, Badge, Dialog, Portal, Spinner
} from '@chakra-ui/react';
import {
  UploadCloud, CheckCircle2, AlertCircle, Layers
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

  const handleBatchUpload = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const files = e.target.files;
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
          title: "No Files Recognised",
          description: "Filenames must contain professors, disciplines, classes, preferences or eligibility.",
          type: "warning",
          duration: 6000,
          closable: true,
        });
      }
    } catch (error: unknown) {
      toaster.create({
        title: "Batch Import System Error",
        description: `${currentFile}: ${
          error instanceof Error ? error.message : 'the file could not be read.'
        } Files after it were not imported.`,
        type: "error",
        duration: 5000,
        closable: true,
      });
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const checklist = [
    { key: 'professors', label: 'Professors Data (professors.csv)' },
    { key: 'disciplines', label: 'Disciplines Data (disciplines.csv)' },
    { key: 'classes', label: 'Classes Data (classes.csv)' },
    { key: 'preferences', label: 'Teaching Preferences (preferences.csv)' },
    { key: 'eligibility', label: 'Eligibility Matrix (eligibility.csv)' },
  ];

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(e) => {
        // A pending auto-close must not fire onto a dialog the user just reopened.
        window.clearTimeout(closeTimer.current);
        setOpen(e.open);
      }}
    >
      <Dialog.Trigger asChild>
        <Button size="sm" colorPalette="blue" variant="solid" disabled={loading}>
          {loading ? (
            <>
              <Spinner size="sm" />
              <Text as="span">Parsing files...</Text>
            </>
          ) : (
            <>
              <Icon as={Layers} boxSize={4} />
              <Text as="span">Bulk Import CSVs</Text>
            </>
          )}
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content maxW="600px" bg="bg.panel" p={6} borderRadius="lg">
            <Dialog.Header mb={4}>
              <HStack>
                <Dialog.Title fontSize="lg" fontWeight="bold" minW="100px">
                  Bulk Data Intake
                </Dialog.Title>
                <Text fontSize="sm" color="fg.muted">
                  Upload all 5 structural CSV files simultaneously. The system auto-detects
                  data types by inspecting file names.
                </Text>
              </HStack>
            </Dialog.Header>

            <Dialog.Body>
              <Box
                bg={loading ? 'bg.muted' : 'bg.subtle'}
                border="2px dashed"
                borderColor="border.emphasized"
                borderRadius="md"
                p={8}
                textAlign="center"
                cursor={loading ? 'not-allowed' : 'pointer'}
                opacity={loading ? 0.6 : 1}
                _hover={loading ? {} : { bg: 'bg.muted', borderColor: 'blue.500' }}
                onClick={() => !loading && fileRef.current?.click()}
                mb={6}
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv"
                  multiple
                  disabled={loading}
                  style={{ display: 'none' }}
                  onChange={handleBatchUpload}
                />
                {loading ? (
                  <Spinner size="xl" color="blue.500" mx="auto" mb={3} display="block" />
                ) : (
                  <Icon as={UploadCloud} boxSize={10} color="blue.500" mx="auto" mb={3} />
                )}
                <Text fontSize="sm" fontWeight="600">
                  {loading ? 'Reading CSV files into memory...' : 'Click to Browse or Drop CSV Files Here'}
                </Text>
                <Text fontSize="xs" color="fg.muted" mt={1}>
                  Select all 5 files at once from your local directory
                </Text>
              </Box>

              <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" mb={3} color="fg.muted">
                Intake Status Checklist
              </Text>
              <VStack align="stretch" gap={2}>
                {checklist.map((item) => {
                  const isLoaded = status[item.key as keyof ImportStatus];
                  return (
                    <HStack
                      key={item.key}
                      justify="space-between"
                      bg="bg.subtle"
                      px={3}
                      py={2}
                      borderRadius="md"
                      border="1px solid"
                      borderColor="border"
                    >
                      <HStack gap={2.5}>
                        <Icon
                          as={isLoaded ? CheckCircle2 : AlertCircle}
                          boxSize={4}
                          color={isLoaded ? "green.500" : "fg.muted"}
                        />
                        <Text fontSize="sm" fontWeight={isLoaded ? "600" : "400"}>
                          {item.label}
                        </Text>
                      </HStack>
                      <Badge colorPalette={isLoaded ? "green" : "gray"} size="sm" variant="subtle">
                        {isLoaded ? "Loaded" : "Pending"}
                      </Badge>
                    </HStack>
                  );
                })}
              </VStack>
            </Dialog.Body>

            <Dialog.Footer mt={6}>
              <Button variant="outline" size="sm" disabled={loading} onClick={() => setOpen(false)}>
                Close
              </Button>
            </Dialog.Footer>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
