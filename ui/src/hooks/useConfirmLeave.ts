import { useEffect } from 'react';
import { useStableCallback } from '@/hooks/useStableCallback';

/** Pede confirmação antes de fechar ou recarregar a aba sempre que `shouldConfirm` for verdadeiro */
export function useConfirmLeave(shouldConfirm: () => boolean): void {
  const check = useStableCallback(shouldConfirm);

  useEffect(() => {
    const confirm = (event: BeforeUnloadEvent): void => {
      if (!check()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', confirm);
    return () => window.removeEventListener('beforeunload', confirm);
  }, [check]);
}
