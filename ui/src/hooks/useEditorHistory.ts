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

/** O histórico de edições e os comandos que o alteram */
export interface EditorHistory {
  history: History;
  /** Aplica um passo desfazível e mostra um aviso com Desfazer */
  commit: (op: Op) => void;
  undo: () => void;
  redo: () => void;
  /** Devolve uma turma ao professor original */
  revert: (cls: number) => void;
  /** Devolve todas as turmas alteradas em um só passo */
  restoreAll: () => void;
  /** Aplica uma proposta de reotimização aceita em um só passo */
  acceptProposal: (changes: Move[]) => void;
  togglePin: (cls: number) => void;
}

/**
 * A atribuição do editor e sua pilha de desfazer, restauradas do rascunho
 * (`utils/edit/draft.ts`) e salvas nele a cada mudança. Toda função retornada
 * tem identidade estável.
 */
export function useEditorHistory(
  model: EditModel, original: string[], jobId: string, notify: (message: SnackbarMessage) => void,
  editing: boolean,
): EditorHistory {
  // Lido uma só vez: ler apaga um rascunho inválido, e uma segunda leitura não o reportaria.
  const [draftRead] = useState(
    () => readDraft(
      jobId, model.classes.map(c => c.weights), new Set(model.professors.map(p => p.alias)),
    ),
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

  // Atualizado após cada renderização: o Desfazer de um aviso antigo precisa do histórico atual.
  const latest = useRef<History>(history);
  const latestEditing = useRef<boolean>(editing);
  useEffect(() => {
    latest.current = history;
    latestEditing.current = editing;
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
          if (!latestEditing.current) {
            notify({ text: 'Volte para a versão Editada para desfazer.' });
            return;
          }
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
