import { useRef, useState, type JSX, type KeyboardEvent, type PointerEvent } from 'react';
import { Box } from '@chakra-ui/react';
import { GUTTER, SPLIT } from '@/components/edit/style';

/** Arrow-key step in px, and with Shift held */
const STEP = 16;
const BIG_STEP = 48;

interface PaneResizerProps {
  /** Which pane it sizes: the list grows to the right, the support panel to the left */
  side: 'left' | 'right';
  /** The pane's width now, in px */
  width: number;
  min: number;
  max: number;
  /** Receives the wanted width; the caller clamps and keeps it */
  onResize: (px: number) => void;
  onReset: () => void;
  label: string;
}

/** A draggable gutter between two panes: pointer, arrow keys, and double-click to restore */
export function PaneResizer({
  side, width, min, max, onResize, onReset, label,
}: PaneResizerProps): JSX.Element {
  const [dragging, setDragging] = useState<boolean>(false);
  const start = useRef<{ x: number; width: number } | null>(null);
  const grow = (dx: number): number => (side === 'left' ? dx : -dx);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, width };
    setDragging(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!start.current) return;
    onResize(start.current.width + grow(event.clientX - start.current.x));
  };
  const endDrag = (): void => {
    start.current = null;
    setDragging(false);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (!direction) return;
    event.preventDefault();
    onResize(width + grow(direction * (event.shiftKey ? BIG_STEP : STEP)));
  };

  return (
    <Box
      role="separator" aria-orientation="vertical" aria-label={label} aria-valuenow={Math.round(width)}
      aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      title="Arraste para redimensionar. Duplo clique restaura."
      position="relative" cursor="col-resize" bg="bg.subtle" w={`${GUTTER}px`}
      css={{
        display: 'none',
        touchAction: 'none',
        [SPLIT]: { display: 'block' },
        '&::before': {
          content: '""', position: 'absolute', top: 0, bottom: 0, left: '4px', width: '1px',
          background: 'var(--chakra-colors-border)',
        },
        '&:hover::before, &:focus-visible::before': {
          left: '3px', width: '3px', background: 'var(--chakra-colors-brand-solid)',
        },
        '&:focus-visible': { outline: 'none' },
        ...(dragging ? {
          '&::before': {
            content: '""', position: 'absolute', top: 0, bottom: 0, left: '3px', width: '3px',
            background: 'var(--chakra-colors-brand-solid)',
          },
        } : {}),
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
    />
  );
}
