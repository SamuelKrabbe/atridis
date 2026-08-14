import { useState, type JSX, type ReactNode } from 'react';
import {
  Box, HStack, Input, InputGroup, Table, Button, Text,
  IconButton, Flex, Badge, Icon, Separator,
} from '@chakra-ui/react';
import { Search, Plus, Trash2, X, Table as TableIcon } from 'lucide-react';

export interface Column<T> {
  key: keyof T | string;
  label: string;
  /** Header shared with adjacent columns, so related fields read as one block. */
  group?: string;
  primary?: boolean;
  width?: string;
}

interface HeaderGroup {
  label: string;
  span: number;
  grouped: boolean;
}

function buildHeaderGroups<T>(columns: Column<T>[]): HeaderGroup[] {
  const groups: HeaderGroup[] = [];
  for (const c of columns) {
    const label = c.group ?? c.label;
    const last = groups[groups.length - 1];
    if (last && c.group && last.grouped && last.label === label) last.span += 1;
    else groups.push({ label, span: 1, grouped: Boolean(c.group) });
  }
  return groups;
}

const HEADER_ROW_HEIGHT = '34px';

export interface FormField {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'select';
  options?: (string | number)[];
  placeholder?: string;
}

interface DataTableProps<T extends Record<string, unknown>> {
  data: T[];
  onDelete: (index: number) => void;
  onAdd?: (row: T) => void;
  columns: Column<T>[];
  renderCell?: (key: string, value: unknown, row: T) => ReactNode;
  formFields?: FormField[];
  defaultNewRow?: Partial<T>;
  emptyMessage?: string;
  maxHeight?: string | number;
}

export function DataTable<T extends Record<string, unknown>>({
  data,
  onDelete,
  onAdd,
  columns,
  renderCell,
  formFields,
  defaultNewRow = {},
  emptyMessage = 'No data. Import a CSV or manually add a record.',
  maxHeight = '550px',
}: DataTableProps<T>): JSX.Element {
  const [search, setSearch] = useState<string>('');
  const [showForm, setShowForm] = useState<boolean>(false);
  const [newRow, setNewRow] = useState<Record<string, unknown>>({ ...defaultNewRow });

  const filtered = data.filter((row: T) =>
    columns.some((col: Column<T>) => {
      const v = row[col.key as string];
      return v !== null && v !== undefined &&
        String(v).toLowerCase().includes(search.toLowerCase());
    })
  );

  const handleAdd = (): void => {
    if (onAdd) {
      onAdd(newRow as T);
      setNewRow({ ...defaultNewRow });
      setShowForm(false);
    }
  };

  const realIndex = (filteredIdx: number): number => data.indexOf(filtered[filteredIdx]);

  const hasGroups: boolean = columns.some((c: Column<T>) => Boolean(c.group));
  const headerGroups: HeaderGroup[] = buildHeaderGroups(columns);

  return (
    <Box
      bg="bg.panel"
      border="1px solid"
      borderColor="border"
      borderTop="4px solid"
      borderTopColor="blue.500"
      borderRadius="lg"
      boxShadow="sm"
      overflow="hidden"
      width="100%"
    >
      <HStack
        justify="space-between"
        bg="bg.subtle"
        px={5}
        py={3.5}
        borderBottom="1px solid"
        borderColor="border"
        flexWrap="wrap"
        gap={3}
      >
        <HStack gap={2.5}>
          <Icon as={TableIcon} boxSize={5} color="blue.500" />
          <Text fontWeight="600" fontSize="sm">Active Data Repository</Text>
          <Badge colorPalette="blue" variant="subtle" size="sm" fontFamily="mono">
            {filtered.length} / {data.length} Rows
          </Badge>
        </HStack>

        <HStack gap={2.5}>
          <InputGroup
            maxW="260px"
            startElement={<Icon as={Search} boxSize={3.5} color="fg.muted" />}
          >
            <Input
              size="sm"
              placeholder="Search records…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              bg="bg.panel"
            />
          </InputGroup>

          {formFields && onAdd && (
            <Button
              size="sm"
              variant="outline"
              colorPalette="blue"
              onClick={() => setShowForm((v) => !v)}
            >
              <Icon as={showForm ? X : Plus} boxSize={4} />
              {showForm ? 'Close Form' : 'Add Record'}
            </Button>
          )}
        </HStack>
      </HStack>

      {showForm && formFields && (
        <Box bg="bg.muted" p={5} borderBottom="1px solid" borderColor="border">
          <Text fontWeight="600" fontSize="sm" mb={3} color="blue.600">
            Create New Repository Entry
          </Text>
          <Flex gap={4} flexWrap="wrap">
            {formFields.map((f: FormField) => (
              <Box key={f.key} minW="160px" flex="1">
                <Text
                  fontSize="xs"
                  fontFamily="mono"
                  color="fg.muted"
                  mb={1}
                  textTransform="uppercase"
                  letterSpacing="wide"
                >
                  {f.label}
                </Text>
                {f.type === 'select' ? (
                  <select
                    value={String(newRow[f.key] ?? '')}
                    onChange={(e) =>
                      setNewRow((r) => ({ ...r, [f.key]: e.target.value }))
                    }
                    style={{
                      width: '100%',
                      padding: '6px 10px',
                      background: 'var(--chakra-colors-bg-panel)',
                      border: '1px solid var(--chakra-colors-border)',
                      borderRadius: '6px',
                      color: 'var(--chakra-colors-fg)',
                      fontSize: '0.8rem',
                      outline: 'none',
                      fontFamily: 'inherit',
                    }}
                  >
                    <option value="">— Select —</option>
                    {f.options?.map((o) => (
                      <option key={String(o)} value={String(o)}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    size="sm"
                    type={f.type || 'text'}
                    placeholder={f.placeholder}
                    bg="bg.panel"
                    value={String(newRow[f.key] ?? '')}
                    onChange={(e) =>
                      setNewRow((r) => ({
                        ...r,
                        [f.key]:
                          f.type === 'number'
                            ? e.target.value === ''
                              ? ''
                              : Number(e.target.value)
                            : e.target.value,
                      }))
                    }
                  />
                )}
              </Box>
            ))}
          </Flex>
          <HStack mt={4} gap={2}>
            <Button size="sm" colorPalette="blue" onClick={handleAdd}>
              <Icon as={Plus} boxSize={4} /> Save to Repository
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
          </HStack>
          <Separator mt={4} />
        </Box>
      )}

      <Box overflowX="auto" maxH={maxHeight}>
        <Table.Root size="sm" striped>
          <Table.Header>
            <Table.Row bg="bg.subtle">
              {headerGroups.map((g: HeaderGroup, idx: number) => (
                <Table.ColumnHeader
                  key={`${g.label}-${idx}`}
                  colSpan={g.span}
                  textAlign={g.span > 1 ? 'center' : 'left'}
                  fontSize="xs"
                  fontFamily="mono"
                  textTransform="uppercase"
                  letterSpacing="wide"
                  color="fg.muted"
                  whiteSpace="nowrap"
                  h={HEADER_ROW_HEIGHT}
                  px={idx === 0 ? 5 : 3}
                  position="sticky"
                  top={0}
                  zIndex={3}
                  bg="bg.subtle"
                >
                  {g.label}
                </Table.ColumnHeader>
              ))}
              <Table.ColumnHeader
                width="50px"
                px={5}
                position="sticky"
                top={0}
                zIndex={3}
                bg="bg.subtle"
              />
            </Table.Row>
            {hasGroups && (
              <Table.Row bg="bg.subtle">
                {columns.map((c: Column<T>, idx: number) => (
                  <Table.ColumnHeader
                    key={String(c.key)}
                    width={c.width}
                    textAlign={c.group ? 'center' : 'left'}
                    fontSize="xs"
                    fontFamily="mono"
                    textTransform="uppercase"
                    letterSpacing="wide"
                    color="fg.muted"
                    whiteSpace="nowrap"
                    h={HEADER_ROW_HEIGHT}
                    px={idx === 0 ? 5 : 3}
                    position="sticky"
                    top={HEADER_ROW_HEIGHT}
                    zIndex={2}
                    bg="bg.subtle"
                  >
                    {c.group ? c.label : ''}
                  </Table.ColumnHeader>
                ))}
                <Table.ColumnHeader
                  width="50px"
                  px={5}
                  position="sticky"
                  top={HEADER_ROW_HEIGHT}
                  zIndex={2}
                  bg="bg.subtle"
                />
              </Table.Row>
            )}
          </Table.Header>
          <Table.Body>
            {filtered.length === 0 ? (
              <Table.Row>
                <Table.Cell
                  colSpan={columns.length + 1}
                  textAlign="center"
                  py={12}
                  color="fg.muted"
                  fontSize="sm"
                >
                  {emptyMessage}
                </Table.Cell>
              </Table.Row>
            ) : (
              filtered.map((row: T, i: number) => (
                <Table.Row key={i}>
                  {columns.map((c: Column<T>, idx: number) => (
                    <Table.Cell
                      key={String(c.key)}
                      fontWeight={c.primary ? '600' : 'normal'}
                      color={c.primary ? 'fg' : 'fg.muted'}
                      fontFamily={c.key === 'Abreviação' ? 'mono' : 'inherit'}
                      fontSize="sm"
                      px={idx === 0 ? 5 : 3}
                    >
                      {renderCell
                        ? renderCell(String(c.key), row[c.key as string], row)
                        : row[c.key as string] !== null && row[c.key as string] !== undefined
                        ? String(row[c.key as string])
                        : <Text as="span" color="border.emphasized">—</Text>}
                    </Table.Cell>
                  ))}
                  <Table.Cell textAlign="right" px={5}>
                    <IconButton
                      size="xs"
                      variant="ghost"
                      aria-label="Delete Record"
                      colorPalette="red"
                      onClick={() => onDelete(realIndex(i))}
                    >
                      <Icon as={Trash2} boxSize={3.5} />
                    </IconButton>
                  </Table.Cell>
                </Table.Row>
              ))
            )}
          </Table.Body>
        </Table.Root>
      </Box>
    </Box>
  );
}
