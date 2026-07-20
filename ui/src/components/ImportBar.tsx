import { useRef, type ChangeEvent, type JSX, type ReactNode } from 'react';
import { HStack, Text, Button, Box, Icon, Badge } from '@chakra-ui/react';
import { Upload, FileSpreadsheet } from 'lucide-react';
import { readFileAsText, parseCSV } from '@/utils/csv';

interface ImportBarProps<T> {
  onImport: (rows: T[]) => void;
  label?: string;
  extra?: ReactNode;
  activeCount?: number;
}

export function ImportBar<T>({
  onImport,
  label = 'Import CSV',
  extra,
  activeCount = 0,
}: ImportBarProps<T>): JSX.Element {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleChange = async (e: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await readFileAsText(file);
    const rows = parseCSV<T>(text);
    if (rows.length) onImport(rows);
    e.target.value = '';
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
          <Box p={2} bg="blue.subtle" color="blue.600" borderRadius="md">
            <Icon as={FileSpreadsheet} boxSize={5} />
          </Box>
          <Box>
            <HStack gap={2}>
              <Text fontSize="sm" fontWeight="600">
                Individual Table Intake
              </Text>
              <Badge size="sm" variant="subtle" colorPalette={activeCount > 0 ? "green" : "gray"}>
                {activeCount > 0 ? `${activeCount} Records Active` : "Empty Store"}
              </Badge>
            </HStack>
            <Text fontSize="xs" color="fg.muted" fontFamily="mono">
              Target File: {label}
            </Text>
          </Box>
        </HStack>

        <HStack gap={2}>
          {extra}
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()}>
            <Icon as={Upload} boxSize={4} /> Replace Table Data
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
