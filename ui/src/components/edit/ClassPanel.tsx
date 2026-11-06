import { memo, useMemo, useRef, type JSX } from 'react';
import { Box, chakra } from '@chakra-ui/react';
import { Pin, Undo2 } from 'lucide-react';
import { CandidateButton } from '@/components/edit/CandidateButton';
import {
  GroupLabel, IssueChips, NewFigure, Note, PanelHead, Sub, Tag, ToolButton,
} from '@/components/edit/primitives';
import { FONT_SIZE } from '@/components/edit/style';
import { candidatesFor, giverOutcome, type Candidate } from '@/utils/edit/candidates';
import { fmt } from '@/utils/edit/format';
import type { Move } from '@/utils/edit/history';
import { SHIFT_LABELS, type EditModel } from '@/utils/edit/model';
import { ROUNDING, differs, nTerms, type StatsByProfessor } from '@/utils/edit/stats';

const DIGITS = ROUNDING.decimals;

function CandidateRow({
  candidate, cls, holder, editing, onPreview, onMove,
}: {
  candidate: Candidate;
  cls: number;
  holder: string;
  editing: boolean;
  onPreview: (move: Move | null) => void;
  onMove: (move: Move) => void;
}): JSX.Element {
  const { alias, weight, before, after, fresh } = candidate;
  const facts = [<>{before.total} → <NewFigure>{after.total} h</NewFigure></>];
  if (differs(before.W, after.W, DIGITS)) {
    facts.push(<>Peso anual médio {fmt(before.W, DIGITS)} → <NewFigure>{fmt(after.W, DIGITS)}</NewFigure></>);
  }
  if (nTerms(before) !== nTerms(after)) {
    facts.push(<>Disciplinas diferentes {nTerms(before)} → <NewFigure>{nTerms(after)}</NewFigure></>);
  }
  return (
    <CandidateButton
      head={
        <>
          <chakra.span fontWeight="650">{alias}</chakra.span>
          <chakra.span fontSize={FONT_SIZE.xs} color="fg.muted">peso {weight}</chakra.span>
        </>
      }
      apply={`Passar para ${alias}`}
      facts={facts}
      issues={<IssueChips problems={fresh} />}
      move={{ cls, from: holder, to: alias }}
      disabled={!editing}
      onPreview={onPreview}
      onApply={onMove}
    />
  );
}

interface ClassPanelProps {
  model: EditModel;
  cls: number;
  /** Da versão exibida: o professor de cada turma */
  assign: string[];
  stats: StatsByProfessor;
  original: string[];
  editing: boolean;
  pinned: boolean;
  onPin: (cls: number) => void;
  onRevert: (cls: number) => void;
  onClose: () => void;
  onPreview: (move: Move | null) => void;
  onMove: (move: Move) => void;
}

/** Quem pode assumir uma turma e o efeito de cada troca nos dois professores e nos problemas */
export const ClassPanel = memo(function ClassPanel({
  model, cls, assign, stats, original, editing, pinned, onPin, onRevert, onClose, onPreview, onMove,
}: ClassPanelProps): JSX.Element {
  const c = model.classes[cls];
  const holder = assign[cls];
  const moved = editing && holder !== original[cls];

  const candidates = useMemo(
    () => (c.preassigned ? [] : candidatesFor(model, assign, stats, cls)),
    [model, assign, stats, cls, c.preassigned],
  );
  const clean = candidates.filter(x => !x.fresh.length);
  const warned = candidates.filter(x => x.fresh.length);
  const giver = useMemo(
    () => (editing && candidates.length ? giverOutcome(model, assign, stats, cls) : null),
    [editing, candidates.length, model, assign, stats, cls],
  );

  const heading = useRef<HTMLHeadingElement>(null);
  const apply = (next: Move): void => {
    onMove(next);
    heading.current?.focus();
  };
  const row = (candidate: Candidate): JSX.Element => (
    <CandidateRow
      key={candidate.alias} candidate={candidate} cls={cls} holder={holder} editing={editing}
      onPreview={onPreview} onMove={apply}
    />
  );

  return (
    <>
      <PanelHead title={<>{c.label} <Tag>S{c.semester}</Tag></>} headingRef={heading}>
        <Sub>
          {c.discipline_name} · {c.hours} h{SHIFT_LABELS[c.shift] ? ` · ${SHIFT_LABELS[c.shift]}` : ''}
        </Sub>
        <Sub>
          Hoje com <b>{holder}</b> (peso {c.weights[holder] ?? 0})
          {moved && ` · na original: ${original[cls]}`}
        </Sub>
        <Box display="flex" gap="8px" mt="6px" flexWrap="wrap">
          {/* W_cp já prende a turma pré-atribuída ao professor; fixá-la não muda nada. */}
          {editing && (!c.preassigned || pinned) && (
            <ToolButton onClick={() => onPin(cls)}>
              <Pin /> {pinned ? 'Desafixar' : 'Fixar ao reotimizar'}
            </ToolButton>
          )}
          {moved && (
            <ToolButton onClick={() => onRevert(cls)}>
              <Undo2 /> Voltar para {original[cls]}
            </ToolButton>
          )}
          <ToolButton onClick={onClose}>Fechar</ToolButton>
        </Box>
      </PanelHead>

      {c.preassigned ? (
        <Note>
          Turma pré-atribuída a {c.preassigned}. Para mudar, altere a coluna "Professor
          pré-atribuído" na planilha Turmas e execute de novo.
        </Note>
      ) : (
        <>
          {!editing && (
            <Box px="14px" py="8px" bg="yellow.subtle" fontSize={FONT_SIZE.sm} borderBottom="1px solid" borderColor="border">
              Vendo a original. Volte para Editada para alterar.
            </Box>
          )}
          {candidates.length ? (
            <>
              <Box px="14px" pt="14px" fontSize={FONT_SIZE.md} fontWeight="600">Para quem passar {c.label}?</Box>
              <GroupLabel label="Sem problemas novos" count={clean.length} />
              {clean.map(row)}
              {!clean.length && <Note>Nenhum candidato sem problemas novos.</Note>}
              {warned.length > 0 && (
                <>
                  <GroupLabel label="Criam problemas" count={warned.length} />
                  {warned.map(row)}
                </>
              )}
              {giver && (
                <Box
                  m="10px 14px 14px" p="10px 12px" borderRadius="6px" bg="bg.subtle" border="1px solid"
                  borderColor="border" fontSize={FONT_SIZE.sm} display="grid" gap="4px"
                >
                  <b>{giver.alias} depois de ceder a turma</b>
                  <chakra.span color="fg.muted">
                    total {giver.before.total} → {giver.after.total} h (mín{' '}
                    {model.professorByAlias.get(giver.alias)!.annualMin}) · peso anual médio {fmt(giver.before.W, DIGITS)}
                    {' → '}{fmt(giver.after.W, DIGITS)}
                    {nTerms(giver.before) !== nTerms(giver.after)
                      && ` · disciplinas diferentes ${nTerms(giver.before)} → ${nTerms(giver.after)}`}
                  </chakra.span>
                  {giver.fresh.length
                    ? <IssueChips problems={giver.fresh} />
                    : <chakra.span color="fg.muted">Nenhum problema novo.</chakra.span>}
                </Box>
              )}
            </>
          ) : (
            <Note>Nenhum outro professor elegível e ativo neste semestre.</Note>
          )}
        </>
      )}
    </>
  );
});
