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
 * A API aponta falhas pela linha do CSV, em que o cabeçalho é a linha 1 (`idx + 2`). Vale
 * porque as linhas ficam na ordem de importação.
 */
const CSV_LINE_OFFSET = 2;
const HIGHLIGHT_MS = 2500;

export interface Column<T> {
  key: keyof T | string;
  label: string;
  /** Cabeçalho comum a colunas vizinhas, que agrupa campos relacionados */
  group?: string;
  primary?: boolean;
  width?: string;
  align?: 'left' | 'right';
}

/** Botão de ícone das ações da linha, oculto até a linha receber hover ou foco */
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
      // A altura da linha vem deste botão, não do padding da célula.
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

/** Resultado da busca, com o índice nos dados sem filtro */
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
/** Altura estimada de uma linha sem quebra, até cada linha se medir */
const ROW_HEIGHT = 35.5;

const LINE_COL_WIDTH = '72px';
/** Cabe o botão de confirmar exclusão, que ocupa o lugar dos dois ícones */
const ACTION_COL_WIDTH = '92px';
/** Prazo para confirmar uma exclusão antes que ela seja cancelada */
const CONFIRM_MS = 5000;
/**
 * Abaixo desta largura a tabela rola na horizontal em vez de espremer as colunas.
 * Colunas sem largura declarada dividem o que sobra.
 */
const TABLE_MIN_WIDTH = '900px';

/**
 * Pedido de salto vindo de fora da tabela. Cada objeto novo dispara o salto, mesmo que a
 * linha seja a mesma.
 */
export interface GotoRequest {
  line: number;
}

/** Deixa o App levar a tabela de uma página até uma linha */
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

function coerceFieldValue(field: FormField, raw: string): unknown {
  if (field.type !== 'number') return raw;
  return raw === '' ? '' : Number(raw);
}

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
    const rawOptions = field.options ?? [];
    const options: string[] = rawOptions.map(String);
    // As opções vêm de outra tabela e podem não ter o valor da linha (a referência quebrada
    // que o validador aponta). Sem isto o select fica em branco.
    const isOrphan: boolean = current !== '' && !options.includes(current);

    return (
      <select
        value={current}
        autoFocus={autoFocus}
        aria-label={field.label}
        // Devolve a opção original: o select só entrega texto, e um número como 1 deve voltar número.
        onChange={(e) => onChange(rawOptions.find(o => String(o) === e.target.value) ?? e.target.value)}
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
        <option value="">— Selecione —</option>
        {isOrphan && <option value={current}>{current} — fora da lista</option>}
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
      aria-label={field.label}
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
  /** Substitui a linha em `index`. Só funciona com `formFields`, que definem os campos. */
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
 * Planilha de entrada como tabela editável e pesquisável. As linhas ficam na ordem de
 * importação: `goto` e os erros da API dependem disso para achar a linha do CSV.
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
  maxHeight,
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

  const armDelete = (index: number): void => {
    setConfirmingDelete(index);
    window.clearTimeout(confirmTimer.current);
    confirmTimer.current = window.setTimeout(() => setConfirmingDelete(null), CONFIRM_MS);
  };

  const disarmDelete = (): void => {
    window.clearTimeout(confirmTimer.current);
    setConfirmingDelete(null);
  };

  // Excluir desloca os índices seguintes, e uma edição aberta apontaria para a linha errada.
  const handleDelete = (index: number): void => {
    disarmDelete();
    cancelEdit();
    onDelete(index);
  };

  const scrollRef = useRef<HTMLDivElement>(null);
  const highlightTimer = useRef<number | undefined>(undefined);
  // Com busca ativa, o salto espera a tabela sem filtro renderizar a linha.
  const pendingLine = useRef<number | null>(null);

  useEffect(() => () => {
    window.clearTimeout(highlightTimer.current);
    window.clearTimeout(confirmTimer.current);
  }, []);

  // Cada resultado guarda seu índice em `data`: procurá-lo a cada linha renderizada seria
  // quadrático.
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

  // Só as linhas visíveis são montadas: Preferências tem centenas de linhas e travaria a
  // troca de aba. O React Compiler pula este componente porque os getters leem medições ao
  // vivo; nada daqui chega a um filho memoizado, então não há outro efeito.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });
  const virtualRows = virtualizer.getVirtualItems();

  const scrollToLine = (line: number): void => {
    const target: number = filtered.findIndex(
      (f: FilteredRow<T>) => f.index === line - CSV_LINE_OFFSET
    );
    // Sem `smooth`: a rolagem suave para antes do destino enquanto as linhas se medem.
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
      setLineError(`A linha 1 é o cabeçalho do CSV. Digite um número de ${CSV_LINE_OFFSET} a ${lastLine}.`);
      return;
    }
    if (line > lastLine) {
      setLineError(`O arquivo termina na linha ${lastLine}.`);
      return;
    }

    setLineError('');
    // Limpa a busca antes, para a linha de destino estar renderizada.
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
    // A tabela acabou de montar com a troca de aba: espera as linhas entrarem no layout.
    const frame: number = window.requestAnimationFrame(() => goToLine(goto.line));
    return () => window.cancelAnimationFrame(frame);
    // Quem dispara o salto é um objeto de pedido novo, não uma linha nova.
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
      flex="1"
      minH={0}
      display="flex"
      flexDir="column"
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
              aria-label="Buscar registros"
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
            Novo registro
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

      {/* Contêiner de rolagem nos dois eixos: o virtualizador mede por ele. */}
      <Box overflow="auto" flex="1" minH="240px" maxH={maxHeight} ref={scrollRef}>
        {/* Layout fixo: o automático mede as colunas pelas linhas montadas, que a
            virtualização troca ao rolar, e as colunas pulariam. */}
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
                title="Número da linha do CSV, o mesmo que as mensagens de erro citam"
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
              {/* Espaçadores no lugar das linhas não montadas, para a barra de rolagem
                  refletir a tabela inteira. */}
              {padTop > 0 && <tr aria-hidden="true" style={{ height: padTop }} />}
              {virtualRows.map((virtualRow) => {
                const { row, index } = filtered[virtualRow.index];
                const csvLine = index + CSV_LINE_OFFSET;
                const isHighlighted = highlighted === csvLine;
                const isEditing = editingIndex === index;
                return (
                // Chave pela linha do CSV, não pela posição filtrada: uma busca não reaproveita o
                // DOM de outra linha.
                <Table.Row
                  key={csvLine}
                  // As alturas variam (nome longo quebra), então cada linha se mede. Sem
                  // isso um salto erra por centenas de pixels.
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
