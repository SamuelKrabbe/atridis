import { useRef } from 'react';
import { HStack, Text, Button } from '@chakra-ui/react';
import { Upload } from 'lucide-react';
import { readFileAsText } from '../utils/csv';
import { parseCSV } from '../utils/csv';

interface ImportBarProps<T> {
  onImport: (rows: T[]) => void;
  label?: string;
  extra?: React.ReactNode;
}

export function ImportBar<T>({ onImport, label = 'Import CSV', extra }: ImportBarProps<T>) {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await readFileAsText(file);
    const rows = parseCSV<T>(text);
    if (rows.length) onImport(rows);
    e.target.value = '';
  };

  return (
    <HStack
      gap={3} px={3} py={2}
      bg="bg.subtle" border="1px solid" borderColor="border"
      borderRadius="md" mb={4} flexWrap="wrap"
    >
      <Text fontSize="xs" color="fg.muted" fontFamily="mono" flexShrink={0}>{label}</Text>
      <Button size="xs" variant="outline" onClick={() => fileRef.current?.click()}>
        <Upload size={12} />
        Choose file
      </Button>
      <input ref={fileRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={handleChange} />
      {extra}
    </HStack>
  );
}
