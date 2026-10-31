import { VStack, HStack, Text, Button, Icon } from '@chakra-ui/react';
import { Download, FileJson, Layers } from 'lucide-react';
import type { Content } from '@/types/solver';
import { toRows, toCSVString, toJSONString, timestamp, downloadText } from '@/utils/solverResult';
import { ReportTable } from '@/components/results/ReportTable';
import { resolveColumns, withPreAndPds } from '@/components/results/columnLayouts';
import { METRIC_COLUMNS } from '@/utils/histograms';
import type { JSX } from 'react';

interface ResultViewProps {
  content: Content;
  label: string;
  filenameBase: string;
  status: string;
}

export function ResultView({ content, filenameBase, status }: ResultViewProps): JSX.Element {
  const rows = toRows(content);
  const columns = resolveColumns(filenameBase, rows.length ? Object.keys(rows[0]) : []);

  const handleDownload = (downloadFormat: 'csv' | 'json'): void => {
    const text = downloadFormat === 'csv' ? toCSVString(content) : toJSONString(content);
    const mime = downloadFormat === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json;charset=utf-8;';
    const filename = `${filenameBase}_${status}_${timestamp()}.${downloadFormat}`;
    downloadText(text, filename, mime);
  };

  return (
    <VStack align="stretch" gap={3.5}>
      <HStack justify="space-between" wrap="wrap" gap={3} bg="bg.subtle" px={3} py={2} borderRadius="md" border="1px solid" borderColor="border">
        <HStack gap={2} color="fg.muted">
          <Icon as={Layers} boxSize={3.5} />
          <Text fontSize="xs" fontWeight="500">
            <strong>{rows.length}</strong> registros em <strong>{columns.length}</strong> colunas.
          </Text>
        </HStack>
        
        <HStack gap={2}>
          <Text fontSize="10px" fontFamily="mono" textTransform="uppercase" color="fg.label" fontWeight="label" mr={1}>
            Exportar dados
          </Text>
          <Button 
            size="xs" 
            variant="outline" 
            colorPalette="gray"
            onClick={() => handleDownload('csv')} 
            disabled={!rows.length}
          >
            <Icon as={Download} boxSize={3} /> CSV
          </Button>
          <Button 
            size="xs" 
            variant="outline" 
            colorPalette="gray"
            onClick={() => handleDownload('json')} 
            disabled={!rows.length}
          >
            <Icon as={FileJson} boxSize={3} /> JSON
          </Button>
        </HStack>
      </HStack>

      <ReportTable
        rows={rows}
        columns={columns}
        cellRender={(row, column) => (
          column.key === METRIC_COLUMNS.disciplines.single
            ? withPreAndPds(
              row, column.key, METRIC_COLUMNS.preassigned.single, METRIC_COLUMNS.pds.single,
            )
            : undefined
        )}
      />
    </VStack>
  );
}
