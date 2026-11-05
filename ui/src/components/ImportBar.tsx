import { useRef, type ChangeEvent, type JSX, type ReactNode } from 'react';
import { HStack, Text, Button, Box, Icon, Badge } from '@chakra-ui/react';
import { Upload, FileSpreadsheet } from 'lucide-react';
import { readFileAsText, parseSheetCSV } from '@/utils/csv';
import { toaster } from '@/components/ui/toaster-instance';

interface ImportBarProps<T> {
  onImport: (rows: T[]) => void;
  /** The sheet's column keys in CSV order, which cells are read into by position */
  columns: readonly string[];
  label?: string;
  extra?: ReactNode;
  activeCount?: number;
}

/** Imports one sheet's CSV by position into `columns`, refusing one whose column count differs */
export function ImportBar<T>({
  onImport,
  columns,
  label = 'Importar CSV',
  extra,
  activeCount = 0,
}: ImportBarProps<T>): JSX.Element {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleChange = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      const rows = parseSheetCSV<T>(text, columns);
      if (rows.length) onImport(rows);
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
    <Box
      bg="bg.subtle"
      border="1px solid"
      borderColor="border"
      borderRadius="md"
      p={3}
      mb={6}
    >
      <HStack justify="space-between" flexWrap="wrap" gap={3}>
        <HStack gap={3}>
          <Box p={2} bg="brand.subtle" color="brand.600" borderRadius="md">
            <Icon as={FileSpreadsheet} boxSize={5} />
          </Box>
          <Box>
            <HStack gap={2}>
              <Text fontSize="sm" fontWeight="600">
                Importação por tabela
              </Text>
              <Badge size="sm" variant="subtle" colorPalette={activeCount > 0 ? "green" : "gray"}>
                {activeCount > 0 ? `${activeCount} registros carregados` : "Sem dados"}
              </Badge>
            </HStack>
            <Text fontSize="xs" color="fg.muted" fontFamily="mono">
              Arquivo esperado: {label}
            </Text>
          </Box>
        </HStack>

        <HStack gap={2}>
          {extra}
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
            <Icon as={Upload} boxSize={4} /> Substituir dados
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".csv"
            style={{ display: 'none' }}
            onChange={handleChange}
          />
        </HStack>
      </HStack>
    </Box>
  );
}
