import { toaster } from '@/components/ui/toaster-instance';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useStableCallback } from '@/hooks/useStableCallback';
import { describeException } from '@/utils/apiError';

const PANES_KEY = 'atridis-editar-paineis';

/** Width limits and defaults of the editor's side panes, in px */
export const PANE_LIMITS = { left: [240, 480], right: [280, 600] } as const;
/** The left default fits the four filter chips on one line */
const PANE_DEFAULTS = { left: 350, right: 360 } as const;

export type PaneSide = keyof typeof PANE_LIMITS;
type PaneWidths = Partial<Record<PaneSide, number>>;

function warnPanesNotSaved(error: unknown): void {
  toaster.create({
    title: 'Não foi possível guardar a largura dos painéis',
    description: describeException(error),
    type: 'warning',
    duration: 5000,
    closable: true,
  });
}

function clampPane(side: PaneSide, px: number): number {
  const [min, max] = PANE_LIMITS[side];
  return Math.round(Math.min(max, Math.max(min, px)));
}

/**
 * The side panes' widths, kept per browser in localStorage. Only a width the
 * user dragged to is stored, so a later change to the defaults reaches
 * everyone who never resized.
 */
export function usePaneWidths(): {
  widths: Record<PaneSide, number>;
  resize: (side: PaneSide, px: number) => void;
  reset: (side: PaneSide) => void;
} {
  const [stored, setStored] = usePersistentState<PaneWidths>(PANES_KEY, {}, warnPanesNotSaved, 'local');
  const width = (side: PaneSide): number => {
    const saved = stored?.[side];
    return clampPane(side, typeof saved === 'number' && Number.isFinite(saved) ? saved : PANE_DEFAULTS[side]);
  };
  const resize = useStableCallback((side: PaneSide, px: number): void => {
    setStored({ ...stored, [side]: clampPane(side, px) });
  });
  const reset = useStableCallback((side: PaneSide): void => {
    const rest = { ...stored };
    delete rest[side];
    setStored(rest);
  });
  return { widths: { left: width('left'), right: width('right') }, resize, reset };
}
