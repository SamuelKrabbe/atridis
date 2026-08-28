import { Box, Text, Table } from '@chakra-ui/react';
import type { ReactNode } from 'react';

export interface ResultColumn {
  /** Column name as returned by the API. */
  key: string;
  label: string;
  /** Header shared with adjacent columns, so related metrics read as one block. */
  group?: string;
  /** Set on a header the user wrote, such as a filename, to keep its own case. */
  verbatim?: boolean;
}

interface HeaderGroup {
  label: string;
  span: number;
  grouped: boolean;
  verbatim: boolean;
  /** First column of a group that follows another one, so a rule opens it. */
  boundary: boolean;
}

function buildHeaderGroups(columns: ResultColumn[]): HeaderGroup[] {
  const groups: HeaderGroup[] = [];
  let grouped = 0;
  for (const c of columns) {
    const label = c.group ?? c.label;
    const last = groups[groups.length - 1];
    if (last && c.group && last.grouped && last.label === label) last.span += 1;
    else {
      if (c.group) grouped += 1;
      groups.push({
        label,
        span: 1,
        grouped: Boolean(c.group),
        // A group label is always a solution's name; a plain one only when said so.
        verbatim: Boolean(c.group) || Boolean(c.verbatim),
        boundary: Boolean(c.group) && grouped > 1,
      });
    }
  }
  return groups;
}

// Groups sit side by side with nothing but alignment telling them apart, so the
// column opening each one carries a rule down the whole table.
function groupBoundaryKeys(columns: ResultColumn[]): Set<string> {
  const keys = new Set<string>();
  let grouped = 0;
  columns.forEach((c, idx) => {
    if (!c.group || columns[idx - 1]?.group === c.group) return;
    grouped += 1;
    if (grouped > 1) keys.add(c.key);
  });
  return keys;
}

const GROUP_BORDER = '2px solid';
const GROUP_BORDER_COLOR = 'border.emphasized';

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
  const boundaries = groupBoundaryKeys(columns);

  return (
    <Box>
      <Box maxH={maxHeight} overflow="auto" border="1px solid" borderColor="border" borderRadius="md">
        {/* No striping, like the input tables: its tone sits too close to the
            status badge fills and costs them their contrast. */}
        <Table.Root size="sm" variant="line">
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
                  // Shouting a filename back is not the string the user picked.
                  textTransform={g.verbatim ? 'none' : 'uppercase'}
                  letterSpacing="wide"
                  color="fg.muted"
                  borderLeft={g.boundary ? GROUP_BORDER : undefined}
                  borderLeftColor={GROUP_BORDER_COLOR}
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
                    textTransform="uppercase"
                    letterSpacing="wide"
                    color="fg.muted"
                    borderLeft={boundaries.has(c.key) ? GROUP_BORDER : undefined}
                    borderLeftColor={GROUP_BORDER_COLOR}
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
              <Table.Row
                key={i}
                _hover={{ bg: 'bg.subtle' }}
                transition="background 0.12s ease"
              >
                {columns.map(c => {
                  const custom = cellRender?.(row, c);
                  return (
                    <Table.Cell
                      key={c.key}
                      fontSize="xs"
                      fontFamily="mono"
                      textAlign={c.group ? 'center' : 'left'}
                      borderLeft={boundaries.has(c.key) ? GROUP_BORDER : undefined}
                      borderLeftColor={GROUP_BORDER_COLOR}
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
