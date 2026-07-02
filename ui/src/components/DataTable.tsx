import { useState, type ReactNode } from 'react';
import {
  Box, HStack, Input, InputGroup, 
  TableRoot, TableHeader, TableBody, TableRow,
  TableColumnHeader, TableCell, TableScrollArea,
  Button, Text, IconButton, Flex,
} from '@chakra-ui/react';
import { Search, Plus, Trash2, X } from 'lucide-react';

export interface Column<T> {
  key: keyof T | string;
  label: string;
  primary?: boolean;
  width?: string;
}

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
  emptyMessage = 'No data. Import a CSV or add a row.',
  maxHeight = 'calc(100vh - 300px)',
}: DataTableProps<T>) {
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [newRow, setNewRow] = useState<Record<string, unknown>>({ ...defaultNewRow });

  const filtered = data.filter(row =>
    columns.some(col => {
      const v = row[col.key as string];
      return v !== null && v !== undefined &&
        String(v).toLowerCase().includes(search.toLowerCase());
    })
  );

  const handleAdd = () => {
    if (onAdd) {
      onAdd(newRow as T);
      setNewRow({ ...defaultNewRow });
      setShowForm(false);
    }
  };

  const realIndex = (filteredIdx: number) => data.indexOf(filtered[filteredIdx]);

  return (
    <Box display="flex" flexDirection="column" width="100%">
      {/* Toolbar */}
      <HStack mb={3} gap={2} flexWrap="wrap">
        <InputGroup maxW="300px" startElement={<Search size={13} style={{ color: 'var(--chakra-colors-fg-muted)' }} />}>
          <Input
            size="sm" placeholder="Search…"
            value={search} onChange={e => setSearch(e.target.value)}
          />
        </InputGroup>
        <Text fontSize="xs" fontFamily="mono" color="fg.muted" ml={1}>
          {filtered.length}/{data.length} rows
        </Text>
        {formFields && onAdd && (
          <Button size="xs" variant="outline" ml="auto" onClick={() => setShowForm(v => !v)}>
            <Plus size={12} />
            Add row
          </Button>
        )}
      </HStack>

      {/* Add form */}
      {showForm && formFields && (
        <Box
          bg="bg.subtle" border="1px solid" borderColor="border"
          borderRadius="md" p={4} mb={4}
        >
          <Text fontWeight="600" fontSize="sm" mb={3}>New entry</Text>
          <Flex gap={3} flexWrap="wrap">
            {formFields.map(f => (
              <Box key={f.key} minW="140px" flex="1">
                <Text fontSize="xs" fontFamily="mono" color="fg.muted" mb={1} textTransform="uppercase" letterSpacing="wide">
                  {f.label}
                </Text>
                {f.type === 'select' ? (
                  <select
                    value={String(newRow[f.key] ?? '')}
                    onChange={e => setNewRow(r => ({ ...r, [f.key]: e.target.value }))}
                    style={{
                      width: '100%', padding: '6px 10px',
                      background: 'var(--chakra-colors-bg)', border: '1px solid var(--chakra-colors-border)',
                      borderRadius: '6px', color: 'var(--chakra-colors-fg)', fontSize: '0.8rem',
                      outline: 'none', fontFamily: 'inherit',
                    }}
                  >
                    <option value="">—</option>
                    {f.options?.map(o => <option key={String(o)} value={String(o)}>{o}</option>)}
                  </select>
                ) : (
                  <Input
                    size="sm"
                    type={f.type || 'text'}
                    placeholder={f.placeholder}
                    value={String(newRow[f.key] ?? '')}
                    onChange={e => setNewRow(r => ({
                      ...r,
                      [f.key]: f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value,
                    }))}
                  />
                )}
              </Box>
            ))}
          </Flex>
          <HStack mt={3} gap={2}>
            <Button size="sm" colorPalette="blue" onClick={handleAdd}>
              <Plus size={12} /> Add
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
              <X size={12} /> Cancel
            </Button>
          </HStack>
        </Box>
      )}

      {/* Table Container */}
      <Box 
        border="1px solid" 
        borderColor="border" 
        borderRadius="lg" 
        overflow="hidden"
        width="100%"
      >
        <TableScrollArea maxH={maxHeight}>
          <TableRoot size="sm" stickyHeader>
            <TableHeader>
              <TableRow bg="bg.subtle">
                {columns.map(c => (
                  <TableColumnHeader
                    key={String(c.key)} width={c.width}
                    fontSize="xs" fontFamily="mono" textTransform="uppercase"
                    letterSpacing="wide" color="fg.muted" py={2}
                    bg="bg.subtle"
                  >
                    {c.label}
                  </TableColumnHeader>
                ))}
                <TableColumnHeader width="40px" bg="bg.subtle" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={columns.length + 1} textAlign="center" py={10} color="fg.muted" fontSize="sm">
                    {emptyMessage}
                  </TableCell>
                </TableRow>
              ) : (
                filtered.map((row, i) => (
                  <TableRow key={i} _hover={{ bg: 'bg.subtle' }}>
                    {columns.map(c => (
                      <TableCell
                        key={String(c.key)}
                        fontWeight={c.primary ? '500' : 'normal'}
                        color={c.primary ? 'fg' : 'fg.muted'}
                        fontSize="sm"
                      >
                        {renderCell
                          ? renderCell(String(c.key), row[c.key as string], row)
                          : (row[c.key as string] !== null && row[c.key as string] !== undefined
                            ? String(row[c.key as string])
                            : <Text as="span" color="border.emphasized">—</Text>)
                        }
                      </TableCell>
                    ))}
                    <TableCell>
                      <IconButton
                        size="xs" variant="ghost" aria-label="Delete"
                        colorPalette="red" onClick={() => onDelete(realIndex(i))}
                      >
                        <Trash2 size={11} />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </TableRoot>
        </TableScrollArea>
      </Box>
    </Box>
  );
}
