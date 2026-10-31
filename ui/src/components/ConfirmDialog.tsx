import type { JSX, ReactNode } from 'react';
import { Button, CloseButton, Dialog, Portal } from '@chakra-ui/react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  /** Paints the confirm button red, for an action that throws work away */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** An in-app yes/no question, used where `window.confirm` would break the page's look and its tests */
export function ConfirmDialog({
  open, title, children, confirmLabel, cancelLabel = 'Cancelar', destructive = false,
  onConfirm, onCancel,
}: ConfirmDialogProps): JSX.Element {
  return (
    <Dialog.Root
      open={open} placement="center" role="alertdialog"
      onOpenChange={details => { if (!details.open) onCancel(); }}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content maxW="460px" bg="bg.panel" borderRadius="xl">
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body fontSize="sm" color="fg.muted">{children}</Dialog.Body>
            <Dialog.Footer>
              <Button variant="outline" onClick={onCancel}>{cancelLabel}</Button>
              <Button colorPalette={destructive ? 'red' : 'brand'} onClick={onConfirm}>
                {confirmLabel}
              </Button>
            </Dialog.Footer>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="sm" aria-label="Fechar" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
