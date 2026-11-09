import { useState } from 'react';
import { toaster } from '@/components/ui/toaster-instance';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useStableCallback } from '@/hooks/useStableCallback';
import { describeException } from '@/utils/apiError';

const PANES_KEY = 'atridis-editar-paineis';

/** Largura mínima e máxima dos painéis laterais do editor, em px */
export const PANE_LIMITS = { left: [240, 480], right: [280, 600] } as const;
const PANE_DEFAULTS = { left: 377, right: 360 } as const;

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

function omit(widths: PaneWidths, side: PaneSide): PaneWidths {
  const rest = { ...widths };
  delete rest[side];
  return rest;
}

function clampPane(side: PaneSide, px: number): number {
  const [min, max] = PANE_LIMITS[side];
  return Math.round(Math.min(max, Math.max(min, px)));
}

/**
 * Larguras dos painéis laterais, no localStorage. Só a largura que o usuário
 * arrastou é gravada, para uma mudança nos padrões chegar a quem nunca
 * redimensionou. Durante o arrasto a largura vive só em memória; `persist` grava.
 */
export function usePaneWidths(): {
  widths: Record<PaneSide, number>;
  resize: (side: PaneSide, px: number, persist: boolean) => void;
  reset: (side: PaneSide) => void;
} {
  const [stored, setStored] = usePersistentState<PaneWidths>(PANES_KEY, {}, warnPanesNotSaved, 'local');
  const [live, setLive] = useState<PaneWidths>({});
  const width = (side: PaneSide): number => {
    const saved = live[side] ?? stored?.[side];
    return clampPane(side, typeof saved === 'number' && Number.isFinite(saved) ? saved : PANE_DEFAULTS[side]);
  };
  const resize = useStableCallback((side: PaneSide, px: number, persist: boolean): void => {
    const next = clampPane(side, px);
    if (!persist) {
      setLive(current => ({ ...current, [side]: next }));
      return;
    }
    setLive(current => omit(current, side));
    setStored({ ...stored, [side]: next });
  });
  const reset = useStableCallback((side: PaneSide): void => {
    setLive(current => omit(current, side));
    setStored(omit(stored ?? {}, side));
  });
  return { widths: { left: width('left'), right: width('right') }, resize, reset };
}
