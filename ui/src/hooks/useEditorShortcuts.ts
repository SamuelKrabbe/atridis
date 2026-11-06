import { useEffect } from 'react';
import { useStableCallback } from '@/hooks/useStableCallback';

interface Shortcuts {
  /** `false` enquanto um diálogo controla o teclado */
  enabled: boolean;
  undo: () => void;
  redo: () => void;
  /** Escape: fecha o painel lateral */
  escape: () => void;
}

const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';

/** Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y e Escape no editor, exceto ao digitar em um campo */
export function useEditorShortcuts(shortcuts: Shortcuts): void {
  const onKeyDown = useStableCallback((event: KeyboardEvent): void => {
    if (!shortcuts.enabled) return;
    if (event.target instanceof HTMLElement && event.target.closest(TYPING)) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || event.shiftKey) shortcuts.redo();
      else shortcuts.undo();
    } else if (event.key === 'Escape' && !event.defaultPrevented) {
      shortcuts.escape();
    }
  });

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);
}
