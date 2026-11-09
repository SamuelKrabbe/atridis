import {
  useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type JSX, type ReactNode,
} from 'react';
import { Box } from '@chakra-ui/react';
import { ClassPanel } from '@/components/edit/ClassPanel';
import { ConsistencyBanner } from '@/components/edit/ConsistencyBanner';
import { EditorResults } from '@/components/edit/EditorResults';
import { EditorTopBar } from '@/components/edit/EditorTopBar';
import { FocusPane, type ScrollRequest } from '@/components/edit/FocusPane';
import { HomePrompt, OverviewPanel } from '@/components/edit/OverviewPanel';
import { PaneResizer } from '@/components/edit/PaneResizer';
import { ProfessorList } from '@/components/edit/ProfessorList';
import { ReoptimizeDialog } from '@/components/edit/ReoptimizeDialog';
import { FONT_SIZE, GUTTER, MOTION, MOTION_MS, SPLIT, STACKED } from '@/components/edit/style';
import { TakePanel } from '@/components/edit/TakePanel';
import { ExportAllMenu } from '@/components/results/ExportAllMenu';
import { toaster } from '@/components/ui/toaster-instance';
import { useEditorEvaluation } from '@/hooks/useEditorEvaluation';
import { useEditorHistory } from '@/hooks/useEditorHistory';
import { useEditorShortcuts } from '@/hooks/useEditorShortcuts';
import { PANE_LIMITS, usePaneWidths } from '@/hooks/usePaneWidths';
import { useReoptimization } from '@/hooks/useReoptimization';
import type { SnackbarMessage } from '@/hooks/useSnackbar';
import { useStableCallback } from '@/hooks/useStableCallback';
import type { Discrepancy } from '@/utils/edit/consistency';
import { countLabel } from '@/utils/edit/format';
import { changedIds, type Move } from '@/utils/edit/history';
import type { EditModel } from '@/utils/edit/model';
import type { ProfessorFilter } from '@/utils/edit/search';
import { solutionCsv } from '@/utils/edit/solution';
import { EDITOR_TABS, tabIds, type EditorTab } from '@/utils/edit/tabs';
import type { SolveSnapshot } from '@/utils/edit/snapshot';
import { allStats, objectives, totalProblems } from '@/utils/edit/stats';
import type { ErrorLocation } from '@/utils/errorLocation';
import { collectCharts, type ChartsExporter } from '@/utils/chartExport';
import { evaluationEntries } from '@/utils/evaluation';
import { isChartFormat, resultExportGroups, type ExportFormat } from '@/utils/exportAll';
import { sheetEntry, toJSONString } from '@/utils/solverResult';
import type { ZipEntry } from '@/utils/zip';

/**
 * Tempo de hover num candidato antes da pré-visualização. Sem ele, passar o ponteiro pela
 * lista (ou rolá-la sob ele) recalcularia os cards a cada linha.
 */
const PREVIEW_DELAY_MS = 90;

/**
 * O que o painel lateral mostra; 'none' o fecha. 'overview' exige um card aberto: sem card,
 * a visão inicial já mostra a visão geral.
 */
type Panel = 'none' | 'overview' | 'class' | 'take';

// Objetos estáticos: o Emotion cria uma regra por valor distinto e reestilizaria a página a
// cada abertura e fechamento.
const WORKSPACE_GRID = {
  [SPLIT]: {
    overflow: 'hidden',
    // Cinco trilhas, aberto ou fechado: a transição só interpola listas do mesmo tamanho.
    gridTemplateColumns: `var(--left) ${GUTTER}px minmax(0, 1fr) var(--right-gutter) var(--right)`,
    // Só ao abrir ou fechar, para a divisória arrastada acompanhar o ponteiro.
    '&[data-slide=in]': { transition: `grid-template-columns ${MOTION.enter}` },
    '&[data-slide=out]': { transition: `grid-template-columns ${MOTION.exit}` },
  },
} as const;
const SIDE_PANE = {
  [STACKED]: {
    display: 'block', overflow: 'visible', borderTop: '1px solid var(--chakra-colors-border)',
    '&[data-empty]': { display: 'none' },
  },
} as const;
const SIDE_CONTENT = { [STACKED]: { width: 'auto', height: 'auto', overflow: 'visible' } } as const;

/** Sentido da última troca de aba */
type Axis = 'forward' | 'backward';

/**
 * Edição e Resultados dividem a mesma célula da grade e ficam montados: a aba oculta guarda
 * a rolagem e o estado. Só a visibilidade e o `inert` mudam.
 */
function paneMotion(shown: boolean, axis: Axis | null): { visibility: 'visible' | 'hidden'; animation?: string } {
  return {
    visibility: shown ? 'visible' : 'hidden',
    animation: axis ? `edit-axis-${shown ? 'in' : 'out'}-${axis} ${MOTION.axis}` : undefined,
  };
}

/** Conteúdo do painel lateral, já resolvido a partir de `Panel` */
type SideView = { kind: 'class'; cls: number } | { kind: 'take'; alias: string } | { kind: 'overview' };

/** Chave de remontagem: um assunto novo entra com fade-in em vez de trocar no lugar */
function sideKey(view: SideView): string {
  if (view.kind === 'class') return `class-${view.cls}`;
  return view.kind === 'take' ? `take-${view.alias}` : 'overview';
}

interface WorkspaceProps {
  model: EditModel;
  original: string[];
  jobId: string;
  snapshot: SolveSnapshot;
  /** Onde os números do editor para `original` divergem dos relatórios do otimizador */
  discrepancies: Discrepancy[];
  notify: (message: SnackbarMessage) => void;
  onClose: () => void;
  /** Sai do editor e vai à planilha que um problema aponta */
  onGoTo: (location: ErrorLocation) => void;
}

/**
 * Todo o estado do editor e o layout de três painéis. Os painéis são memoizados e todo
 * handler passado a eles é estável, então uma troca em hover re-renderiza só a barra do
 * topo e os cards afetados. Mantenha assim ao criar uma prop, ou o editor trava em máquinas
 * lentas.
 */
export function EditorWorkspace({
  model, original, jobId, snapshot, discrepancies, notify, onClose, onGoTo,
}: WorkspaceProps): JSX.Element {
  const [acknowledged, setAcknowledged] = useState<boolean>(false);
  useEffect(() => {
    if (discrepancies.length) {
      console.error('Editor and optimizer disagree on this solution:', discrepancies);
    }
  }, [discrepancies]);

  const {
    history, commit, undo, redo, revert, restoreAll, acceptProposal, togglePin,
  } = useEditorHistory(model, original, jobId, notify);
  const originalStats = useMemo(() => allStats(model, original), [model, original]);
  const originalObjectives = useMemo(() => objectives(model, originalStats), [model, originalStats]);
  // Os números de cada atribuição reaproveitam os da anterior: só os professores afetados
  // ganham objetos novos, e as linhas e cards memoizados dos demais não re-renderizam.
  const [lastEdit, setLastEdit] = useState(() => ({
    assign: history.assign, stats: allStats(model, history.assign, originalStats),
  }));
  let editStats = lastEdit.stats;
  if (lastEdit.assign !== history.assign) {
    editStats = allStats(model, history.assign, lastEdit.stats);
    setLastEdit({ assign: history.assign, stats: editStats });
  }
  const editObjectives = useMemo(() => objectives(model, editStats), [model, editStats]);
  const violations = totalProblems(editStats);

  const [focus, setFocus] = useState<string[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [panel, setPanel] = useState<Panel>('none');
  const [takeFor, setTakeFor] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProfessorFilter>('all');
  const [query, setQuery] = useState<string>('');
  const [hover, setHover] = useState<Move | null>(null);
  const [scrollRequest, setScrollRequest] = useState<ScrollRequest | null>(null);

  const hoverTimer = useRef<number | undefined>(undefined);
  const workspace = useRef<HTMLDivElement>(null);
  const aside = useRef<HTMLDivElement>(null);
  useEffect(() => () => window.clearTimeout(hoverTimer.current), []);
  const previewMove = useStableCallback((next: Move | null): void => {
    window.clearTimeout(hoverTimer.current);
    // Sair também espera: ir de um candidato a outro troca a pré-visualização numa só
    // renderização.
    hoverTimer.current = window.setTimeout(() => setHover(next), PREVIEW_DELAY_MS);
  });
  const clearPreview = (): void => {
    window.clearTimeout(hoverTimer.current);
    setHover(null);
  };

  // Pré-visualização em baixa prioridade: clique e rolagem nunca esperam por ela.
  const shownHover = useDeferredValue(hover);
  const preview = useMemo(() => {
    if (!shownHover) return null;
    const assign = history.assign.slice();
    assign[shownHover.cls] = shownHover.to;
    const stats = allStats(model, assign, editStats);
    return { stats, objectives: objectives(model, stats) };
  }, [shownHover, history.assign, model, editStats]);

  const reoptimization = useReoptimization(model, snapshot);

  const requestScroll = (alias: string): void => setScrollRequest(previous => ({
    alias, serial: (previous?.serial ?? 0) + 1,
  }));
  const openFirst = (alias: string): void => setFocus(open => (
    open.includes(alias) ? open : [alias, ...open]
  ));

  // Um candidato removido sob o ponteiro não dispara mouseleave, então toda troca de painel
  // descarta a pré-visualização.
  const closeSupport = useStableCallback((): void => {
    // O painel fechado fica inerte, e o foco cairia no <body>.
    if (aside.current?.contains(document.activeElement)) {
      const chip = workspace.current?.querySelector<HTMLElement>('[data-card] button[aria-pressed="true"]');
      (chip ?? workspace.current?.closest<HTMLElement>('[role="dialog"]'))?.focus();
    }
    clearPreview();
    setPanel('none');
    setSelected(null);
  });
  // Sem card aberto a visão inicial já mostra a visão geral; no painel lateral, duplicaria.
  const showOverview = useStableCallback((): void => {
    clearPreview();
    setPanel(focus.length ? 'overview' : 'none');
    setSelected(null);
  });

  const move = useStableCallback(({ cls, from, to }: Move): void => {
    const c = model.classes[cls];
    clearPreview();
    setFocus(open => [from, to, ...open.filter(alias => alias !== from && alias !== to)]);
    commit({ label: `${c.label} (S${c.semester}): ${from} → ${to}`, changes: [{ cls, from, to }] });
  });

  const pickClass = useStableCallback((cls: number): void => {
    clearPreview();
    setSelected(cls);
    setPanel('class');
    openFirst(history.assign[cls]);
  });
  const focusProfessor = useStableCallback((alias: string): void => {
    if (focus.includes(alias)) {
      requestScroll(alias);
      return;
    }
    setFocus([alias]);
    if (panel === 'take') {
      clearPreview();
      setPanel('none');
    }
  });
  const addProfessor = useStableCallback((alias: string): void => {
    if (!focus.includes(alias)) setFocus(open => [...open, alias]);
    requestScroll(alias);
  });
  const takeOver = useStableCallback((alias: string): void => {
    clearPreview();
    setTakeFor(alias);
    setPanel('take');
    openFirst(alias);
  });
  // Na volta à visão inicial, a visão geral deixada no painel lateral reapareceria com o
  // próximo card.
  const closeCard = useStableCallback((alias: string): void => {
    const rest = focus.filter(a => a !== alias);
    setFocus(rest);
    if (!rest.length && panel === 'overview') setPanel('none');
  });
  const closeAllCards = useStableCallback((): void => {
    setFocus([]);
    if (panel === 'overview') setPanel('none');
  });

  const evaluate = useEditorEvaluation(model, snapshot.payload);
  const charts = useRef<ChartsExporter | null>(null);
  const tabIdBase = useId();
  const [tab, setTab] = useState<EditorTab>('edit');
  // `null` até a primeira troca, para nada animar ao abrir.
  const [axis, setAxis] = useState<Axis | null>(null);
  const results = useRef<HTMLDivElement>(null);
  const switchTab = useStableCallback((next: EditorTab): void => {
    if (next === tab) return;
    const order = (value: EditorTab): number => EDITOR_TABS.findIndex(option => option.value === value);
    // A aba que sai fica inerte, e o foco cairia no <body>, fora do laço do Tab.
    if (workspace.current?.contains(document.activeElement) || results.current?.contains(document.activeElement)) {
      document.getElementById(tabIds(tabIdBase, next).tab)?.focus();
    }
    clearPreview();
    setAxis(order(next) > order(tab) ? 'forward' : 'backward');
    setTab(next);
  });
  const prefetchTab = useStableCallback((next: EditorTab): void => {
    // A resposta fica no cache da avaliação; uma falha volta ao abrir a aba.
    if (next === 'results' && violations === 0) void evaluate(history.assign);
  });
  const showProblems = useStableCallback((): void => {
    switchTab('edit');
    showOverview();
  });
  // A prop muda a cada renderização do pai; estável, não re-renderiza os resultados ocultos.
  const goTo = useStableCallback(onGoTo);

  // Uma solução com violações não passa na avaliação: o pacote leva só a solução.
  const collectExport = async (format: ExportFormat): Promise<ZipEntry[]> => {
    if (isChartFormat(format)) {
      // Os gráficos só existem desenhados, e só a aba Resultados os desenha.
      switchTab('results');
      await evaluate(history.assign);
      return collectCharts(charts, format);
    }
    if (violations === 0) return evaluationEntries(await evaluate(history.assign), format, 'edited');
    const csv = solutionCsv(model, history.assign);
    toaster.create({
      title: 'Exportada só a solução',
      description: `Ela viola ${countLabel(violations, 'restrição', 'restrições')} (R3–R7); planilhas `
        + 'de resultados só existem para uma solução sem violações.',
      type: 'warning', duration: 8000, closable: true,
    });
    return [sheetEntry(format === 'csv' ? csv : toJSONString(csv), 'solution_edited', format)];
  };

  const accept = useStableCallback((changes: Move[]): void => {
    acceptProposal(changes);
    reoptimization.dismiss();
  });

  useEditorShortcuts({
    enabled: reoptimization.state.phase === 'idle',
    undo,
    redo,
    escape: () => { if (tab === 'edit' && panel !== 'none') closeSupport(); },
  });

  const { widths, resize, reset } = usePaneWidths();
  const resizeLeft = useStableCallback((px: number, persist: boolean) => resize('left', px, persist));
  const resizeRight = useStableCallback((px: number, persist: boolean) => resize('right', px, persist));
  const resetLeft = useStableCallback(() => reset('left'));
  const resetRight = useStableCallback(() => reset('right'));

  const pinned = useMemo(() => new Set(history.pins), [history.pins]);
  const current = useMemo(
    () => ({ stats: editStats, objectives: editObjectives }),
    [editStats, editObjectives],
  );
  const reoptimize = useStableCallback(() => reoptimization.start(history.assign, pinned));

  let side: SideView | null = null;
  if (panel === 'class' && selected !== null) side = { kind: 'class', cls: selected };
  else if (panel === 'take' && takeFor) side = { kind: 'take', alias: takeFor };
  else if (panel === 'overview' && focus.length) side = { kind: 'overview' };
  const sideOpen = side !== null;

  // O painel desliza ao fechar ainda mostrando o último conteúdo, que por isso sobrevive ao
  // estado que o escolheu.
  const [lastSide, setLastSide] = useState<SideView | null>(side);
  if (side && sideKey(side) !== (lastSide && sideKey(lastSide))) setLastSide(side);
  const [wasOpen, setWasOpen] = useState<boolean>(sideOpen);
  const [sliding, setSliding] = useState<boolean>(false);
  if (wasOpen !== sideOpen) {
    setWasOpen(sideOpen);
    setSliding(true);
  }
  useEffect(() => {
    if (!sliding) return;
    // Com folga: soltar o conteúdo exatamente em MOTION_MS o apaga um quadro antes do fim.
    const timer = window.setTimeout(() => setSliding(false), MOTION_MS + 50);
    return () => window.clearTimeout(timer);
  }, [sliding, wasOpen]);
  const shownSide = side ?? (sliding ? lastSide : null);

  let support: ReactNode = null;
  if (shownSide?.kind === 'class') {
    support = (
      <ClassPanel
        model={model} cls={shownSide.cls} assign={history.assign} stats={editStats} original={original}
        pinned={pinned.has(shownSide.cls)}
        onPin={togglePin} onRevert={revert} onClose={closeSupport}
        onPreview={previewMove} onMove={move}
      />
    );
  } else if (shownSide?.kind === 'take') {
    support = (
      <TakePanel
        model={model} alias={shownSide.alias} assign={history.assign} stats={editStats}
        onClose={closeSupport} onPreview={previewMove} onMove={move}
      />
    );
  } else if (shownSide?.kind === 'overview') {
    support = (
      <OverviewPanel
        model={model} stats={editStats} assign={history.assign} original={original}
        sub="Clique numa turma para ver quem pode assumi-la, com o efeito de cada troca."
        onFocus={focusProfessor} onTake={takeOver} onRevert={revert} onRestoreAll={restoreAll}
        onClose={closeSupport}
      />
    );
  }

  const homeHasNews = violations > 0 || changedIds(history.assign, original).length > 0;

  const warn = discrepancies.length > 0 && !acknowledged;
  return (
    <Box
      gridRow="1 / -1" minH={0} display="grid" animation="edit-fade-in 160ms ease-out"
      gridTemplateRows={warn ? 'auto auto minmax(0, 1fr)' : 'auto minmax(0, 1fr)'}
    >
      {warn && (
        <ConsistencyBanner
          discrepancies={discrepancies} onAcknowledge={() => setAcknowledged(true)}
        />
      )}
      <EditorTopBar
        canUndo={history.past.length > 0} canRedo={history.future.length > 0}
        onUndo={undo} onRedo={redo} pins={history.pins.length}
        canReoptimize={history.pins.length > 0 && reoptimization.state.phase === 'idle'}
        onReoptimize={reoptimize}
        tab={tab} onTab={switchTab} onPrefetch={prefetchTab} tabIdBase={tabIdBase}
        exportMenu={
          <ExportAllMenu
            groups={resultExportGroups(violations > 0
              ? 'Só existem para uma solução sem violações (R3–R7).'
              : undefined)}
            archiveName="solucao_editada"
            collect={collectExport}
            buttonProps={{
              size: 'sm', h: '30px', px: '11px', fontSize: FONT_SIZE.sm, colorPalette: 'brand', variant: 'solid',
            }}
          />
        }
        onClose={onClose}
        objectives={editObjectives} original={originalObjectives}
        preview={preview?.objectives ?? null} problems={violations}
        onProblems={showProblems}
      />
      <Box minH={0} display="grid" gridTemplateColumns="minmax(0, 1fr)" overflow="hidden">
        <Box
          ref={workspace} gridArea="1 / 1" minH={0} display="grid" gridTemplateColumns="1fr" overflow="auto"
          role="tabpanel" id={tabIds(tabIdBase, 'edit').panel} aria-labelledby={tabIds(tabIdBase, 'edit').tab}
          inert={tab !== 'edit'} {...paneMotion(tab === 'edit', axis)}
          style={{
            '--left': `${widths.left}px`,
            '--right-gutter': sideOpen ? `${GUTTER}px` : '0px',
            '--right': sideOpen ? `${widths.right}px` : '0px',
            '--side-width': `${widths.right}px`,
          } as CSSProperties}
          data-slide={sliding ? (sideOpen ? 'in' : 'out') : undefined}
          css={WORKSPACE_GRID}
        >
          <ProfessorList
            model={model} stats={editStats} assign={history.assign} original={original}
            focus={focus} filter={filter} query={query} onFilter={setFilter} onQuery={setQuery}
            onFocus={focusProfessor} onAdd={addProfessor} onPickClass={pickClass}
          />
          <PaneResizer
            side="left" width={widths.left} min={PANE_LIMITS.left[0]} max={PANE_LIMITS.left[1]}
            onResize={resizeLeft} onReset={resetLeft}
            label="Redimensionar lista de professores"
          />
          {focus.length ? (
            <FocusPane
              model={model} focus={focus} stats={editStats} preview={preview?.stats ?? null}
              original={original} selected={selected} pins={pinned}
              scrollRequest={scrollRequest} onPick={pickClass}
              onClose={closeCard} onCloseAll={closeAllCards} onTake={takeOver}
            />
          ) : (
            <Box
              as="section" aria-label="Visão geral" minH={0} overflow="auto"
              css={{ [STACKED]: { overflow: 'visible' } }}
            >
              {homeHasNews ? (
                <Box
                  maxW="720px" mx="auto" my="14px" bg="bg.panel" border="1px solid" borderColor="border"
                  borderRadius="lg" overflow="clip" animation="edit-fade-in 140ms ease-out"
                  css={{ [STACKED]: { my: 0, borderRadius: 0, borderInline: 'none' } }}
                >
                  <OverviewPanel
                    model={model} stats={editStats} assign={history.assign} original={original}
                    sub="Escolha um professor na lista, ou busque uma turma. Use + para comparar lado a lado."
                    onFocus={focusProfessor} onTake={takeOver} onRevert={revert} onRestoreAll={restoreAll}
                    omitEmpty
                  />
                </Box>
              ) : (
                <HomePrompt />
              )}
            </Box>
          )}
          {/* Fechado, continua montado com largura zero para poder deslizar; `inert` o tira do
              alcance do teclado. */}
          <Box display="contents" inert={!sideOpen}>
            <PaneResizer
              side="right" width={widths.right} min={PANE_LIMITS.right[0]} max={PANE_LIMITS.right[1]}
              onResize={resizeRight} onReset={resetRight}
              label="Redimensionar painel de apoio"
            />
            <Box
              ref={aside} as="aside" aria-label="Painel de apoio" bg="bg.panel" minH={0} overflow="hidden"
              display="flex" justifyContent="flex-end" data-empty={sideOpen ? undefined : ''} css={SIDE_PANE}
            >
              {/* Largura total desde o primeiro quadro, presa à direita: a trilha que abre o
                  revela pela borda em vez de refazer o layout a cada quadro. */}
              <Box flexShrink={0} w="var(--side-width)" h="100%" overflow="auto" css={SIDE_CONTENT}>
                {shownSide && (
                  <Box key={sideKey(shownSide)} animation="edit-fade-in 140ms ease-out">{support}</Box>
                )}
              </Box>
            </Box>
          </Box>
        </Box>
        <Box
          ref={results} gridArea="1 / 1" minH={0} overflow="auto" role="tabpanel" id={tabIds(tabIdBase, 'results').panel}
          aria-labelledby={tabIds(tabIdBase, 'results').tab} inert={tab !== 'results'}
          {...paneMotion(tab === 'results', axis)}
        >
          <EditorResults
            active={tab === 'results'} assign={history.assign} problems={violations}
            evaluate={evaluate} onProblems={showProblems} onGoTo={goTo} chartsRef={charts}
          />
        </Box>
      </Box>
      <ReoptimizeDialog
        model={model} reoptimization={reoptimization} assign={history.assign} pins={pinned}
        current={current} onAccept={accept}
        onUnpin={togglePin} onGoTo={goTo}
      />
    </Box>
  );
}
