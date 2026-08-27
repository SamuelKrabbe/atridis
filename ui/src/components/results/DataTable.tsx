import { Box, Text, Table } from '@chakra-ui/react';
import type { ReactNode } from 'react';

export interface ResultColumn {
  /** Column name as returned by the API. */
  key: string;
  label: string;
  /** Header shared with adjacent columns, so related metrics read as one block. */
  group?: string;
}

interface HeaderGroup {
  label: string;
  span: number;
  grouped: boolean;
}

function buildHeaderGroups(columns: ResultColumn[]): HeaderGroup[] {
  const groups: HeaderGroup[] = [];
  for (const c of columns) {
    const label = c.group ?? c.label;
    const last = groups[groups.length - 1];
    if (last && c.group && last.grouped && last.label === label) last.span += 1;
    else groups.push({ label, span: 1, grouped: Boolean(c.group) });
  }
  return groups;
}

const HEADER_ROW_HEIGHT = '30px';

interface DataTableProps {
  rows: Record<string, unknown>[];
  columns: ResultColumn[];
  /** Overrides one cell's content. Returning undefined falls back to the plain value. */
  cellRender?: (row: Record<string, unknown>, column: ResultColumn) => ReactNode | undefined;
  maxHeight?: string;
}

export function DataTable({ rows, columns, cellRender, maxHeight = '420px' }: DataTableProps) {
  const maxRows = rows.length;

  if (!rows.length) {
    return (
      <Box py={8} textAlign="center" border="1px dashed" borderColor="border" borderRadius="md">
        <Text fontSize="sm" color="fg.muted">No data to display</Text>
      </Box>
    );
  }

  const display = rows.slice(0, maxRows);
  const hasGroups = columns.some(c => Boolean(c.group));
  const headerGroups = buildHeaderGroups(columns);

  return (
    <Box>
      <Box maxH={maxHeight} overflow="auto" border="1px solid" borderColor="border" borderRadius="md">
        <Table.Root size="sm" variant="line" striped>
          <Table.Header>
            <Table.Row>
              {headerGroups.map((g, idx) => (
                <Table.ColumnHeader
                  key={`${g.label}-${idx}`}
                  colSpan={g.span}
                  textAlign={g.span > 1 ? 'center' : 'left'}
                  position="sticky"
                  top={0}
                  bg="bg.subtle"
                  zIndex={3}
                  fontFamily="mono"
                  fontSize="xs"
                  h={HEADER_ROW_HEIGHT}
                  whiteSpace="nowrap"
                >
                  {g.label}
                </Table.ColumnHeader>
              ))}
            </Table.Row>
            {hasGroups && (
              <Table.Row>
                {columns.map(c => (
                  <Table.ColumnHeader
                    key={c.key}
                    textAlign={c.group ? 'center' : 'left'}
                    position="sticky"
                    top={HEADER_ROW_HEIGHT}
                    bg="bg.subtle"
                    zIndex={2}
                    fontFamily="mono"
                    fontSize="xs"
                    h={HEADER_ROW_HEIGHT}
                    whiteSpace="nowrap"
                  >
                    {c.group ? c.label : ''}
                  </Table.ColumnHeader>
                ))}
              </Table.Row>
            )}
          </Table.Header>
          <Table.Body>
            {display.map((row, i) => (
              <Table.Row key={i}>
                {columns.map(c => {
                  const custom = cellRender?.(row, c);
                  return (
                    <Table.Cell
                      key={c.key}
                      fontSize="xs"
                      fontFamily="mono"
                      textAlign={c.group ? 'center' : 'left'}
                      whiteSpace="nowrap"
                    >
                      {custom ?? String(row[c.key] ?? '')}
                    </Table.Cell>
                  );
                })}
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
