import { useEffect, useReducer, useRef, useState } from 'react';
import { toaster } from '@/components/ui/toaster-instance';
import { countLabel } from '@/utils/edit/format';
import {
  changedIds, historyReducer, initialHistory, isLastOp, type History, type Move, type Op,
} from '@/utils/edit/history';
import { readDraft, saveDraft } from '@/utils/edit/draft';
import type { EditModel } from '@/utils/edit/model';
import type { SnackbarMessage } from '@/hooks/useSnackbar';
import { useStableCallback } from '@/hooks/useStableCallback';

/** The edit history, with the commands that change it and tell the user so */
export interface EditorHistory {
  history: History;
  /** Applies one undoable step and says so, with a way to undo it */
  commit: (op: Op) => void;
  undo: () => void;
  redo: () => void;
  /** Sends one class back to its original professor */
  revert: (cls: number) => void;
  /** Sends every changed class back, as one step */
  restoreAll: () => void;
  /** Applies an accepted reoptimization proposal, as one step */
  acceptProposal: (changes: Move[]) => void;
  togglePin: (cls: number) => void;
}

/**
 * The editor's assignment and its undo stack, restored from and saved to the
 * solve's draft (`utils/edit/draft.ts`) on every change. Every returned
 * function is stable, so passing one to a memoized pane costs no re-render.
 */
export function useEditorHistory(
  model: EditModel, original: string[], jobId: string, notify: (message: SnackbarMessage) => void,
): EditorHistory {
  // Read once: reading deletes a draft that no longer fits, so a second read would not report it.
  const [draftRead] = useState(
    () => readDraft(jobId, model.classes.length, new Set(model.professors.map(p => p.alias))),
  );
  const [history, dispatch] = useReducer(historyReducer, original, (solution): History => {
    const { draft } = draftRead;
    return draft
      ? { original: solution, assign: draft.assign, past: draft.past, future: draft.future, pins: draft.pins }
      : initialHistory(solution);
  });

  const discardWarned = useRef<boolean>(false);
  useEffect(() => {
    if (!draftRead.discarded || discardWarned.current) return;
    discardWarned.current = true;
    toaster.create({
      title: 'O rascunho anterior foi descartado',
      description: 'As alterações guardadas desta solução não correspondem mais aos dados e não puderam '
        + 'ser restauradas. A edição recomeça da solução do otimizador.',
      type: 'warning',
      duration: 8000,
      closable: true,
    });
  }, [draftRead]);

  // Written after render so an Undo clicked on a notice reads the history as it is then.
  const latest = useRef<History>(history);
  useEffect(() => {
    latest.current = history;
  });

  const draftWarned = useRef<boolean>(false);
  useEffect(() => {
    if (saveDraft(jobId, history) || draftWarned.current) return;
    draftWarned.current = true;
    toaster.create({
      title: 'O rascunho não está sendo guardado',
      description: 'O navegador recusou gravar as alterações. Elas continuam aqui enquanto o editor '
        + 'estiver aberto, mas se perdem ao recarregar a página.',
      type: 'warning',
      duration: 8000,
      closable: true,
    });
  }, [jobId, history]);

  const commit = useStableCallback((op: Op): void => {
    dispatch({ type: 'apply', op });
    notify({
      text: op.label,
      action: {
        label: 'Desfazer',
        onClick: () => {
          if (!isLastOp(latest.current, op)) {
            notify({ text: 'Esta alteração não é mais a última. Use Desfazer na barra superior.' });
            return;
          }
          dispatch({ type: 'undo' });
        },
      },
    });
  });

  const undo = useStableCallback((): void => {
    const op = latest.current.past.at(-1);
    if (!op) return;
    dispatch({ type: 'undo' });
    notify({ text: `Desfeito: ${op.label}` });
  });

  const redo = useStableCallback((): void => {
    const op = latest.current.future.at(-1);
    if (!op) return;
    dispatch({ type: 'redo' });
    notify({ text: `Refeito: ${op.label}` });
  });

  const revert = useStableCallback((cls: number): void => {
    const c = model.classes[cls];
    commit({
      label: `${c.label} (S${c.semester}) volta para ${original[cls]}`,
      changes: [{ cls, from: latest.current.assign[cls], to: original[cls] }],
    });
  });

  const restoreAll = useStableCallback((): void => {
    const assign = latest.current.assign;
    const ids = changedIds(assign, original);
    if (!ids.length) return;
    commit({
      label: `Original restaurada (${countLabel(ids.length, 'alteração', 'alterações')})`,
      changes: ids.map(cls => ({ cls, from: assign[cls], to: original[cls] })),
    });
  });

  const acceptProposal = useStableCallback((changes: Move[]): void => {
    dispatch({
      type: 'apply',
      op: {
        label: `Reotimização do resto (${countLabel(changes.length, 'alteração', 'alterações')})`,
        changes,
        byOptimizer: true,
      },
    });
    notify({
      text: `Proposta aceita: ${countLabel(changes.length, 'turma mudou', 'turmas mudaram')} de professor.`,
    });
  });

  const togglePin = useStableCallback((cls: number): void => dispatch({ type: 'togglePin', cls }));

  return { history, commit, undo, redo, revert, restoreAll, acceptProposal, togglePin };
}
