import { useCallback, useRef, useState } from 'react';

/** Um aviso do editor, com uma ação opcional (Desfazer) */
export interface SnackbarMessage {
  text: string;
  action?: { label: string; onClick: () => void };
}

export interface ShownMessage extends SnackbarMessage {
  /** Novo a cada aviso: reinicia temporizador e animação mesmo com texto repetido */
  id: number;
}

/**
 * Avisos do editor, um por vez: o mais novo substitui o anterior, para uma
 * sequência de mudanças não empilhar toasts. Erros e alertas vão ao toaster.
 */
export function useSnackbar(): {
  message: ShownMessage | null;
  show: (m: SnackbarMessage) => void;
  hide: () => void;
} {
  const [message, setMessage] = useState<ShownMessage | null>(null);
  const next = useRef<number>(0);
  const show = useCallback((m: SnackbarMessage) => {
    next.current += 1;
    setMessage({ ...m, id: next.current });
  }, []);
  const hide = useCallback(() => setMessage(null), []);
  return { message, show, hide };
}
