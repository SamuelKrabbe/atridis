import { Box, Text, Table } from '@chakra-ui/react';

export function DataTable({ rows, columns }: { rows: Record<string, unknown>[]; columns: string[] }) {
  const maxRows = rows.length;

  if (!rows.length) {
    return (
      <Box py={8} textAlign="center" border="1px dashed" borderColor="border" borderRadius="md">
        <Text fontSize="sm" color="fg.muted">No data to display</Text>
      </Box>
    );
  }

  const display = rows.slice(0, maxRows);

  return (
    <Box>
      <Box maxH="420px" overflow="auto" border="1px solid" borderColor="border" borderRadius="md">
        <Table.Root size="sm" variant="line" striped>
          <Table.Header>
            <Table.Row>
              {columns.map(col => (
                <Table.ColumnHeader
                  key={col}
                  position="sticky"
                  top={0}
                  bg="bg.subtle"
                  zIndex={1}
                  fontFamily="mono"
                  fontSize="xs"
                  whiteSpace="nowrap"
                >
                  {col}
                </Table.ColumnHeader>
              ))}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {display.map((row, i) => (
              <Table.Row key={i}>
                {columns.map(col => (
                  <Table.Cell key={col} fontSize="xs" fontFamily="mono" whiteSpace="nowrap">
                    {String(row[col] ?? '')}
                  </Table.Cell>
                ))}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </Box>
      {rows.length > maxRows && (
        <Text fontSize="xs" color="fg.muted" mt={2}>
          Showing {maxRows} of {rows.length} rows — download for the complete dataset.
        </Text>
      )}
    </Box>
  );
}
