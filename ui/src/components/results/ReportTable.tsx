import {
  Badge, Box, HStack, Icon, IconButton, Input, InputGroup, Table, Text,
  type TableCellProps,
} from '@chakra-ui/react';
import { Search, X } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { formatCell } from '@/utils/numberFormat';

export interface ResultColumn {
  /** Column name as returned by the API */
  key: string;
  label: string;
  /** Header shared with adjacent columns, so related metrics read as one block. */
  group?: string;
  /** Set on a header the user wrote, such as a filename, to keep its own case */
  verbatim?: boolean;
}

interface HeaderGroup {
  label: string;
  span: number;
  grouped: boolean;
  verbatim: boolean;
  /** First column of a group that follows another one, so a rule opens it */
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

interface ReportTableProps {
  rows: Record<string, unknown>[];
  columns: ResultColumn[];
  /** Overrides one cell's content. Returning undefined falls back to the plain value. */
  cellRender?: (row: Record<string, unknown>, column: ResultColumn) => ReactNode | undefined;
  /** One cell's background, such as a highlight. Undefined keeps the row's own. */
  cellBg?: (row: Record<string, unknown>, column: ResultColumn) => TableCellProps['bg'];
  maxHeight?: string;
}

export function ReportTable({
  rows, columns, cellRender, cellBg, maxHeight = '420px',
}: ReportTableProps) {
  const [search, setSearch] = useState<string>('');

  // Matched against the raw values: a cell rendered as a badge has no text.
  const display = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return rows;
    return rows.filter(row =>
      columns.some(c =>
        String(row[c.key] ?? '').toLowerCase().includes(query)
        || formatCell(row[c.key]).toLowerCase().includes(query)
      )
    );
  }, [rows, columns, search]);

  if (!rows.length) {
    return (
      <Box py={8} textAlign="center" border="1px dashed" borderColor="border" borderRadius="md">
        <Text fontSize="sm" color="fg.muted">Nenhum dado a exibir</Text>
      </Box>
    );
  }

  const hasGroups = columns.some(c => Boolean(c.group));
  const headerGroups = buildHeaderGroups(columns);
  const boundaries = groupBoundaryKeys(columns);

  return (
    <Box>
      <HStack justify="space-between" mb={2.5} gap={3} flexWrap="wrap">
        <Badge colorPalette="blue" variant="subtle" size="sm" fontFamily="mono">
          {display.length} / {rows.length} linhas
        </Badge>

        <InputGroup
          maxW="260px"
          startElement={<Icon as={Search} boxSize={3.5} color="fg.muted" />}
          endElement={search ? (
            <IconButton
              size="2xs"
              variant="ghost"
              aria-label="Limpar busca"
              onClick={() => setSearch('')}
            >
              <Icon as={X} boxSize={3.5} />
            </IconButton>
          ) : undefined}
        >
          <Input
            size="sm"
            placeholder="Buscar linhas…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape' && search) setSearch(''); }}
            bg="bg.panel"
          />
        </InputGroup>
      </HStack>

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
                      bg={cellBg?.(row, c)}
                    >
                      {custom ?? formatCell(row[c.key])}
                    </Table.Cell>
                  );
                })}
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Root>
      </Box>

      {search && display.length === 0 && (
        <Text fontSize="xs" color="fg.muted" mt={2}>
          No row matches &ldquo;{search}&rdquo;.
        </Text>
      )}
    </Box>
  );
}
