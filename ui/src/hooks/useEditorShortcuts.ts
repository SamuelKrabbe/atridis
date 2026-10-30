import { useEffect } from 'react';
import { useStableCallback } from '@/hooks/useStableCallback';

interface Shortcuts {
  /** False while a dialog owns the keyboard */
  enabled: boolean;
  undo: () => void;
  redo: () => void;
  /** Escape: back to the support panel's overview */
  escape: () => void;
}

/** Ctrl+Z, Ctrl+Shift+Z and Escape in the editor, except while typing in a field */
export function useEditorShortcuts(shortcuts: Shortcuts): void {
  const onKeyDown = useStableCallback((event: KeyboardEvent): void => {
    if (!shortcuts.enabled) return;
    if (event.target instanceof HTMLElement && event.target.closest('input, textarea')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      if (event.shiftKey) shortcuts.redo();
      else shortcuts.undo();
    } else if (event.key === 'Escape') {
      shortcuts.escape();
    }
  });

  useEffect(() => {
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onKeyDown]);
}
