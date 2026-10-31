import {
  useState, useRef, useEffect, useMemo,
  type JSX, type ReactNode, type ElementType,
} from 'react';
import {
  Box, HStack, Input, InputGroup, Table, Button, Text,
  IconButton, Flex, Badge, Icon, Separator,
} from '@chakra-ui/react';
import {
  Search, Plus, Trash2, X, Pencil, Check, Table as TableIcon, CornerDownLeft,
} from 'lucide-react';
import { useVirtualizer } from '@tanstack/react-virtual';

/**
 * The API reports failures by CSV line, counting the header as line 1 (it formats `idx + 2`).
 * Rows stay in import order, so a row's line is its unfiltered index plus two.
 */
const CSV_LINE_OFFSET = 2;
const HIGHLIGHT_MS = 2500;

export interface Column<T> {
  key: keyof T | string;
  label: string;
  /** Header shared with adjacent columns, so related fields read as one block. */
  group?: string;
  primary?: boolean;
  width?: string;
  align?: 'left' | 'right';
}

/** One icon button in a row's action cell. Hidden until the row is hovered or focused. */
function RowActionButton({
  label,
  icon,
  hoverColor,
  hoverBg,
  onClick,
  alwaysVisible = false,
}: {
  label: string;
  icon: ElementType;
  hoverColor: string;
  hoverBg: string;
  onClick: () => void;
  alwaysVisible?: boolean;
}): JSX.Element {
  return (
    <IconButton
      className={alwaysVisible ? undefined : 'row-actions'}
      size="xs"
      variant="ghost"
      // The button's own min height, not the cell padding, sets the row height.
      boxSize="22px"
      minW="22px"
      aria-label={label}
      title={label}
      color="fg.muted"
      opacity={alwaysVisible ? 1 : 0}
      transition="opacity 0.12s ease, color 0.12s ease"
      _hover={{ color: hoverColor, bg: hoverBg }}
      _focusVisible={{ opacity: 1 }}
      onClick={onClick}
    >
      <Icon as={icon} boxSize={3.5} />
    </IconButton>
  );
}

/** A search hit, with its index in the unfiltered data */
interface FilteredRow<T> {
  row: T;
  index: number;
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
/** Height of an unwrapped body row, the starting guess before each row measures itself */
const ROW_HEIGHT = 35.5;

const LINE_COL_WIDTH = '72px';
/** Wide enough for the confirm button that replaces the two icons while a delete is armed */
const ACTION_COL_WIDTH = '92px';
/** An armed delete disarms itself after this long. */
const CONFIRM_MS = 5000;
/**
 * Below this the fixed columns lose legibility, so the container scrolls horizontally
 * instead. Columns without a declared width share what is left over.
 */
const TABLE_MIN_WIDTH = '900px';

/**
 * A jump from outside the table. Fresh object identity is the trigger, so re-clicking the
 * same line works.
 */
export interface GotoRequest {
  line: number;
}

/** Lets App steer a page's table to a row. */
export interface DataPageProps {
  goto?: GotoRequest | null;
}

export interface FormField {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'select';
  options?: (string | number)[];
  placeholder?: string;
}

/** Reads a form input back as the type the field declares, so numbers stay numbers. */
function coerceFieldValue(field: FormField, raw: string): unknown {
  if (field.type !== 'number') return raw;
  return raw === '' ? '' : Number(raw);
}

/** Shared by the add form and the inline row editor, so both coerce values the same way. */
function FieldInput({
  field,
  value,
  onChange,
  onKeyDown,
  autoFocus = false,
}: {
  field: FormField;
  value: unknown;
  onChange: (value: unknown) => void;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  autoFocus?: boolean;
}): JSX.Element {
  if (field.type === 'select') {
    const current: string = String(value ?? '');
    const options: string[] = (field.options ?? []).map(String);
    // Options come from another table, so a row can hold a value none of them cover — the
    // dangling reference the validator flags. Without this the select renders blank.
    const isOrphan: boolean = current !== '' && !options.includes(current);

    return (
      <select
        value={current}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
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
        {isOrphan && <option value={current}>{current} — not in list</option>}
        {options.map((o: string) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  }

  return (
    <Input
      size="sm"
      type={field.type || 'text'}
      placeholder={field.placeholder}
      bg="bg.panel"
      autoFocus={autoFocus}
      value={String(value ?? '')}
      onChange={(e) => onChange(coerceFieldValue(field, e.target.value))}
      onKeyDown={onKeyDown}
    />
  );
}

interface DataTableProps<T extends Record<string, unknown>> {
  data: T[];
  onDelete: (index: number) => void;
  onAdd?: (row: T) => void;
  /** Replaces the row at `index`. Needs `formFields` too, which supply the inputs. */
  onEdit?: (index: number, row: T) => void;
  columns: Column<T>[];
  renderCell?: (key: string, value: unknown, row: T) => ReactNode;
  formFields?: FormField[];
  defaultNewRow?: Partial<T>;
  emptyMessage?: string;
  maxHeight?: string | number;
  goto?: GotoRequest | null;
}

/**
 * An input sheet as an editable, searchable table
 *
 * Rows keep their import order, which is what lets `goto` and the API's errors address a row
 * by CSV line.
 */
export function DataTable<T extends Record<string, unknown>>({
  data,
  onDelete,
  onAdd,
  onEdit,
  columns,
  renderCell,
  formFields,
  defaultNewRow = {},
  emptyMessage = 'Nenhum dado. Importe um CSV ou adicione um registro.',
  maxHeight = '550px',
  goto = null,
}: DataTableProps<T>): JSX.Element {
  const [search, setSearch] = useState<string>('');
  const [showForm, setShowForm] = useState<boolean>(false);
  const [newRow, setNewRow] = useState<Record<string, unknown>>({ ...defaultNewRow });
  const [lineQuery, setLineQuery] = useState<string>('');
  const [lineError, setLineError] = useState<string>('');
  const [highlighted, setHighlighted] = useState<number | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [confirmingDelete, setConfirmingDelete] = useState<number | null>(null);
  const confirmTimer = useRef<number | undefined>(undefined);
  const searchRef = useRef<HTMLInputElement>(null);

  const clearSearch = (): void => {
    setSearch('');
    searchRef.current?.focus();
  };

  const canEdit: boolean = Boolean(onEdit && formFields);
  const fieldByKey: Map<string, FormField> = useMemo(
    () => new Map((formFields ?? []).map((f: FormField) => [f.key, f])),
    [formFields]
  );

  const startEdit = (index: number, row: T): void => {
    setEditingIndex(index);
    setDraft({ ...row });
  };

  const cancelEdit = (): void => {
    setEditingIndex(null);
    setDraft({});
  };

  const commitEdit = (): void => {
    if (onEdit && editingIndex !== null) onEdit(editingIndex, draft as T);
    cancelEdit();
  };

  const handleEditKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelEdit();
    }
  };

  // Deleting takes two clicks: rows are 22px tall, the buttons only appear on hover, and
  // there is no undo.
  const armDelete = (index: number): void => {
    setConfirmingDelete(index);
    window.clearTimeout(confirmTimer.current);
    confirmTimer.current = window.setTimeout(() => setConfirmingDelete(null), CONFIRM_MS);
  };

  const disarmDelete = (): void => {
    window.clearTimeout(confirmTimer.current);
    setConfirmingDelete(null);
  };

  // A delete shifts every later index, which would point an open edit at the wrong row.
  const handleDelete = (index: number): void => {
    disarmDelete();
    cancelEdit();
    onDelete(index);
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const highlightTimer = useRef<number | undefined>(undefined);
  // A jump while a search is active has to wait for the cleared filter to render the row.
  const pendingLine = useRef<number | null>(null);

  useEffect(() => () => {
    window.clearTimeout(highlightTimer.current);
    window.clearTimeout(confirmTimer.current);
  }, []);

  // Each match carries its index in `data`; looking it up per rendered row instead would be
  // quadratic on the larger tables.
  const filtered: FilteredRow<T>[] = useMemo(() => {
    const needle: string = search.toLowerCase();
    const matches: FilteredRow<T>[] = [];

    data.forEach((row: T, index: number) => {
      const hit: boolean = needle === '' || columns.some((col: Column<T>) => {
        const v = row[col.key as string];
        return v !== null && v !== undefined && String(v).toLowerCase().includes(needle);
      });
      if (hit) matches.push({ row, index });
    });

    return matches;
  }, [data, columns, search]);

  const handleAdd = (): void => {
    if (onAdd) {
      onAdd(newRow as T);
      setNewRow({ ...defaultNewRow });
      setShowForm(false);
    }
  };

  // Only the rows in view are mounted: Preferences runs to hundreds of rows, each a styled
  // Chakra cell per column, enough to stall a tab switch.
  //
  // The getters read live measurements, so React Compiler opts this component out of
  // compilation. Nothing it returns reaches a memoized child, so that is the only effect.
  // eslint-disable-next-line react-hooks/incompatible-library -- see above
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    // Measured: even 4 leaves no blank gap under a hard wheel flick, so 12 is buffer to
    // spare, and a larger window costs cold-mount time on the big tables.
    overscan: 12,
  });
  const virtualRows = virtualizer.getVirtualItems();

  const scrollToLine = (line: number): void => {
    const target: number = filtered.findIndex(
      (f: FilteredRow<T>) => f.index === line - CSV_LINE_OFFSET
    );
    // Instant, not smooth: a smooth scroll cannot land while rows are still measuring.
    if (target !== -1) virtualizer.scrollToIndex(target, { align: 'center' });

    setHighlighted(line);
    window.clearTimeout(highlightTimer.current);
    highlightTimer.current = window.setTimeout(() => setHighlighted(null), HIGHLIGHT_MS);
  };

  useEffect(() => {
    if (pendingLine.current === null) return;
    const line = pendingLine.current;
    pendingLine.current = null;
    scrollToLine(line);
  });

  const goToLine = (line: number): void => {
    const lastLine = data.length + CSV_LINE_OFFSET - 1;

    if (!Number.isInteger(line) || line < CSV_LINE_OFFSET) {
      setLineError(`Line 1 is the CSV header. Enter ${CSV_LINE_OFFSET}–${lastLine}.`);
      return;
    }
    if (line > lastLine) {
      setLineError(`This file ends at line ${lastLine}.`);
      return;
    }

    setLineError('');
    // Clearing the search first guarantees the target row exists in the rendered body.
    if (search) {
      setSearch('');
      pendingLine.current = line;
    } else {
      scrollToLine(line);
    }
  };

  const handleGoToLine = (): void => goToLine(Number(lineQuery));

  useEffect(() => {
    if (!goto) return;
    // The tab switch that mounted this table has just run; wait for the rows to lay out.
    const frame: number = window.requestAnimationFrame(() => goToLine(goto.line));
    return () => window.cancelAnimationFrame(frame);
    // A new request object, not a new line value, is what asks for a jump.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goto]);

  const hasGroups: boolean = columns.some((c: Column<T>) => Boolean(c.group));
  const headerGroups: HeaderGroup[] = buildHeaderGroups(columns);

  const padTop: number = virtualRows.length ? virtualRows[0].start : 0;
  const padBottom: number = virtualRows.length
    ? virtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
    : 0;

  return (
    <Box
      bg="bg.panel"
      border="1px solid"
      borderColor="border"
      borderTop="4px solid"
      borderTopColor="brand.500"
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
          <Icon as={TableIcon} boxSize={5} color="brand.500" />
          <Text fontWeight="600" fontSize="sm">Dados carregados</Text>
          <Badge colorPalette="brand" variant="subtle" size="sm" fontFamily="mono">
            {filtered.length} / {data.length} registros
          </Badge>
        </HStack>

        <HStack gap={2.5} align="start">
          <Box>
            <InputGroup
              w="190px"
              startElement={
                <Text fontSize="xs" fontFamily="mono" color="fg.muted">L</Text>
              }
              endElement={
                <Icon
                  as={CornerDownLeft}
                  boxSize={3.5}
                  color={lineQuery ? 'brand.500' : 'fg.subtle'}
                />
              }
            >
              <Input
                size="sm"
                type="number"
                placeholder="Ir para a linha"
                value={lineQuery}
                bg="bg.panel"
                borderColor={lineError ? 'red.500' : undefined}
                aria-label="Ir para a linha do CSV"
                aria-invalid={Boolean(lineError)}
                onChange={(e) => { setLineQuery(e.target.value); setLineError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter') handleGoToLine(); }}
              />
            </InputGroup>
            {lineError && (
              <Text fontSize="xs" color="red.500" mt={1} maxW="220px">
                {lineError}
              </Text>
            )}
          </Box>

          <InputGroup
            maxW="260px"
            startElement={<Icon as={Search} boxSize={3.5} color="fg.muted" />}
            endElement={search ? (
              <IconButton
                size="2xs"
                variant="ghost"
                aria-label="Limpar busca"
                onClick={clearSearch}
              >
                <Icon as={X} boxSize={3.5} />
              </IconButton>
            ) : undefined}
          >
            <Input
              ref={searchRef}
              size="sm"
              placeholder="Buscar registros…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape' && search) clearSearch(); }}
              bg="bg.panel"
            />
          </InputGroup>

          {formFields && onAdd && (
            <Button
              size="sm"
              variant="outline"
              colorPalette="brand"
              onClick={() => setShowForm((v) => !v)}
            >
              <Icon as={showForm ? X : Plus} boxSize={4} />
              {showForm ? 'Fechar formulário' : 'Adicionar registro'}
            </Button>
          )}
        </HStack>
      </HStack>

      {showForm && formFields && (
        <Box bg="bg.muted" p={5} borderBottom="1px solid" borderColor="border">
          <Text fontWeight="600" fontSize="sm" mb={3} color="brand.600">
            Create New Repository Entry
          </Text>
          <Flex gap={4} flexWrap="wrap">
            {formFields.map((f: FormField) => (
              <Box key={f.key} minW="160px" flex="1">
                <Text
                  fontSize="xs"
                  fontFamily="mono"
                  color="fg.label" fontWeight="label"
                  mb={1}
                  textTransform="uppercase"
                  letterSpacing="wide"
                >
                  {f.label}
                </Text>
                <FieldInput
                  field={f}
                  value={newRow[f.key]}
                  onChange={(v) => setNewRow((r) => ({ ...r, [f.key]: v }))}
                />
              </Box>
            ))}
          </Flex>
          <HStack mt={4} gap={2}>
            <Button size="sm" colorPalette="brand" onClick={handleAdd}>
              <Icon as={Plus} boxSize={4} /> Salvar registro
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
              Cancelar
            </Button>
          </HStack>
          <Separator mt={4} />
        </Box>
      )}

      {/* Explicitly the scroll container on both axes: the virtualizer measures against it. */}
      <Box overflow="auto" maxH={maxHeight} ref={scrollRef}>
        {/* No zebra striping: the stripe tone sits too close to the badge fills in the cells
            and costs them their contrast. Dividers and a hover tint separate rows instead. */}
        {/* Fixed layout: auto layout sizes a column from the rows currently in the DOM, and
            virtualization swaps those as you scroll, so columns would jump on longer values. */}
        <Table.Root size="sm" tableLayout="fixed" minW={TABLE_MIN_WIDTH}>
          <colgroup>
            <col style={{ width: LINE_COL_WIDTH }} />
            {columns.map((c: Column<T>) => (
              <col key={String(c.key)} style={{ width: c.width }} />
            ))}
            <col style={{ width: ACTION_COL_WIDTH }} />
          </colgroup>
          <Table.Header>
            <Table.Row bg="bg.subtle">
              <Table.ColumnHeader
                textAlign="right"
                fontSize="xs"
                fontFamily="mono"
                textTransform="uppercase"
                letterSpacing="wide"
                color="fg.label"
                h={HEADER_ROW_HEIGHT}
                px={3}
                position="sticky"
                top={0}
                zIndex={3}
                bg="bg.subtle"
                borderBottomWidth={hasGroups ? '1px' : '2px'}
                borderColor={hasGroups ? 'border' : 'border.emphasized'}
                title="Número da linha do CSV, igual ao que a API informa nos erros"
              >
                Linha
              </Table.ColumnHeader>
              {headerGroups.map((g: HeaderGroup, idx: number) => (
                <Table.ColumnHeader
                  key={`${g.label}-${idx}`}
                  colSpan={g.span}
                  textAlign={g.span > 1 ? 'center' : (!hasGroups && columns[idx]?.align) || 'left'}
                  fontSize="xs"
                  fontFamily="mono"
                  textTransform="uppercase"
                  letterSpacing="wide"
                  color="fg.label"
                  whiteSpace="nowrap"
                  h={HEADER_ROW_HEIGHT}
                  px={idx === 0 ? 5 : 3}
                  position="sticky"
                  top={0}
                  zIndex={3}
                  bg="bg.subtle"
                  borderBottomWidth={hasGroups ? '1px' : '2px'}
                  borderColor={hasGroups ? 'border' : 'border.emphasized'}
                >
                  {g.label}
                </Table.ColumnHeader>
              ))}
              <Table.ColumnHeader
                px={5}
                position="sticky"
                top={0}
                zIndex={3}
                bg="bg.subtle"
                borderBottomWidth={hasGroups ? '1px' : '2px'}
                borderColor={hasGroups ? 'border' : 'border.emphasized'}
              />
            </Table.Row>
            {hasGroups && (
              <Table.Row bg="bg.subtle">
                <Table.ColumnHeader
                    px={3}
                  position="sticky"
                  top={HEADER_ROW_HEIGHT}
                  zIndex={2}
                  bg="bg.subtle"
                  borderBottomWidth="2px"
                  borderColor="border.emphasized"
                />
                {columns.map((c: Column<T>, idx: number) => (
                  <Table.ColumnHeader
                    key={String(c.key)}
                    textAlign={c.align ?? 'left'}
                    fontSize="xs"
                    fontFamily="mono"
                    textTransform="uppercase"
                    letterSpacing="wide"
                    color="fg.label"
                    whiteSpace="nowrap"
                    h={HEADER_ROW_HEIGHT}
                    px={idx === 0 ? 5 : 3}
                    position="sticky"
                    top={HEADER_ROW_HEIGHT}
                    zIndex={2}
                    bg="bg.subtle"
                    borderBottomWidth="2px"
                    borderColor="border.emphasized"
                  >
                    {c.group ? c.label : ''}
                  </Table.ColumnHeader>
                ))}
                <Table.ColumnHeader
                    px={5}
                  position="sticky"
                  top={HEADER_ROW_HEIGHT}
                  zIndex={2}
                  bg="bg.subtle"
                  borderBottomWidth="2px"
                  borderColor="border.emphasized"
                />
              </Table.Row>
            )}
          </Table.Header>
          <Table.Body>
            {filtered.length === 0 ? (
              <Table.Row>
                <Table.Cell
                  colSpan={columns.length + 2}
                  textAlign="center"
                  py={12}
                  color="fg.muted"
                  fontSize="sm"
                >
                  {emptyMessage}
                </Table.Cell>
              </Table.Row>
            ) : (
              <>
              {/* Spacers stand in for the rows outside the window, so the scrollbar reflects
                  the whole table and not just what is mounted. */}
              {padTop > 0 && <tr aria-hidden="true" style={{ height: padTop }} />}
              {virtualRows.map((virtualRow) => {
                const { row, index } = filtered[virtualRow.index];
                const csvLine = index + CSV_LINE_OFFSET;
                const isHighlighted = highlighted === csvLine;
                const isEditing = editingIndex === index;
                return (
                // Keyed by CSV line, not filtered position, so a search or delete does not
                // hand one row's DOM to another.
                <Table.Row
                  key={csvLine}
                  // Rows are not uniform — a long professor name wraps — so each reports its
                  // real height. Without this a jump lands hundreds of pixels off.
                  ref={virtualizer.measureElement}
                  data-index={virtualRow.index}
                  data-csv-line={csvLine}
                  bg={isEditing ? 'brand.muted' : isHighlighted ? 'brand.subtle' : undefined}
                  _hover={{
                    bg: isEditing ? 'brand.muted' : isHighlighted ? 'brand.subtle' : 'bg.subtle',
                    '& .row-actions': { opacity: 1 },
                  }}
                  _focusWithin={{ '& .row-actions': { opacity: 1 } }}
                  transition="background 0.12s ease"
                >
                  <Table.Cell
                    px={3}
                    py={1.5}
                    textAlign="right"
                    fontFamily="mono"
                    fontSize="xs"
                    color={isHighlighted ? 'brand.fg' : 'fg.subtle'}
                    fontVariantNumeric="tabular-nums"
                  >
                    {csvLine}
                  </Table.Cell>
                  {columns.map((c: Column<T>, idx: number) => {
                    const field: FormField | undefined = fieldByKey.get(String(c.key));
                    return (
                    <Table.Cell
                      key={String(c.key)}
                      fontWeight={c.primary ? '600' : 'normal'}
                      color="fg"
                      fontFamily={c.key === 'Abreviação' ? 'mono' : 'inherit'}
                      fontSize="sm"
                      py={1.5}
                      textAlign={c.align ?? 'left'}
                      fontVariantNumeric={c.align === 'right' ? 'tabular-nums' : undefined}
                      px={idx === 0 ? 5 : 3}
                    >
                      {isEditing && field ? (
                        <FieldInput
                          field={field}
                          value={draft[field.key]}
                          onChange={(v) => setDraft((d) => ({ ...d, [field.key]: v }))}
                          onKeyDown={handleEditKey}
                          autoFocus={idx === 0}
                        />
                      ) : renderCell
                        ? renderCell(String(c.key), row[c.key as string], row)
                        : row[c.key as string] !== null && row[c.key as string] !== undefined
                        ? String(row[c.key as string])
                        : <Text as="span" color="fg.subtle">—</Text>}
                    </Table.Cell>
                    );
                  })}
                  <Table.Cell textAlign="right" px={5} py={1.5}>
                    <HStack gap={0.5} justify="flex-end">
                      {isEditing ? (
                        <>
                          <RowActionButton
                            label={`Salvar a linha ${csvLine} do CSV`}
                            icon={Check}
                            hoverColor="green.500"
                            hoverBg="green.subtle"
                            alwaysVisible
                            onClick={commitEdit}
                          />
                          <RowActionButton
                            label={`Descartar as alterações na linha ${csvLine} do CSV`}
                            icon={X}
                            hoverColor="fg"
                            hoverBg="bg.muted"
                            alwaysVisible
                            onClick={cancelEdit}
                          />
                        </>
                      ) : (
                        confirmingDelete === index ? (
                          <Button
                            size="2xs"
                            colorPalette="red"
                            variant="solid"
                            fontSize="11px"
                            autoFocus
                            aria-label={`Confirmar a exclusão da linha ${csvLine} do CSV`}
                            title="Clique novamente para excluir. A confirmação expira em instantes."
                            onClick={() => handleDelete(index)}
                            onBlur={disarmDelete}
                            onKeyDown={(e) => { if (e.key === 'Escape') disarmDelete(); }}
                          >
                            <Icon as={Trash2} boxSize={3} /> Excluir
                          </Button>
                        ) : (
                        <>
                          {canEdit && (
                            <RowActionButton
                              label={`Editar o registro da linha ${csvLine} do CSV`}
                              icon={Pencil}
                              hoverColor="brand.500"
                              hoverBg="brand.subtle"
                              onClick={() => startEdit(index, row)}
                            />
                          )}
                          <RowActionButton
                            label={`Excluir o registro da linha ${csvLine} do CSV`}
                            icon={Trash2}
                            hoverColor="red.500"
                            hoverBg="red.subtle"
                            onClick={() => armDelete(index)}
                          />
                        </>
                        )
                      )}
                    </HStack>
                  </Table.Cell>
                </Table.Row>
                );
              })}
              {padBottom > 0 && <tr aria-hidden="true" style={{ height: padBottom }} />}
              </>
            )}
          </Table.Body>
        </Table.Root>
      </Box>
    </Box>
  );
}
