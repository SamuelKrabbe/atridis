import { VStack, HStack, Text, Button } from '@chakra-ui/react';
import { Download, FileJson } from 'lucide-react';
import { toaster } from '@/components/ui/toaster';
import type { Content } from '@/types/solver';
import { toRows, toCSVString, toJSONString, timestamp, downloadText } from '@/utils/solverResult';
import { DataTable } from '@/components/results/DataTable';

export function ResultView({
  content, label, filenameBase, status,
}: {
  content: Content;
  label: string;
  filenameBase: string;
  status: string;
}) {
  const rows = toRows(content);
  const columns = rows.length ? Object.keys(rows[0]) : [];

  const handleDownload = (downloadFormat: 'csv' | 'json') => {
    const text = downloadFormat === 'csv' ? toCSVString(content) : toJSONString(content);
    const mime = downloadFormat === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;';
    const filename = `${filenameBase}_${status}_${timestamp()}.${downloadFormat}`;
    downloadText(text, filename, mime);
    toaster.create({
      title: `${label} downloaded`,
      description: filename,
      type: 'success',
      duration: 2500,
      closable: true,
    });
  };

  return (
    <VStack align="stretch" gap={3}>
      <HStack justify="space-between" wrap="wrap" gap={2}>
        <Text fontSize="xs" color="fg.muted">
          {rows.length} row{rows.length === 1 ? '' : 's'} · {columns.length} column{columns.length === 1 ? '' : 's'}
        </Text>
        <HStack gap={1}>
          <Button size="xs" variant="outline" onClick={() => handleDownload('csv')} disabled={!rows.length}>
            <Download size={12} /> CSV
          </Button>
          <Button size="xs" variant="outline" onClick={() => handleDownload('json')} disabled={!rows.length}>
            <FileJson size={12} /> JSON
          </Button>
        </HStack>
      </HStack>
      <DataTable rows={rows} columns={columns} />
    </VStack>
  );
}
