import { memo, useMemo, type JSX } from 'react';
import { chakra } from '@chakra-ui/react';
import { CandidateButton } from '@/components/edit/CandidateButton';
import { IssueChip, NewFigure, Note, PanelHead, Sub, ToolButton } from '@/components/edit/primitives';
import { FONT_SIZE } from '@/components/edit/style';
import { takeItems } from '@/utils/edit/candidates';
import { fmt } from '@/utils/edit/format';
import type { Move } from '@/utils/edit/history';
import type { EditModel } from '@/utils/edit/model';
import { ROUNDING, nTerms, type StatsByProfessor } from '@/utils/edit/stats';

const DIGITS = ROUNDING.decimals;

interface TakePanelProps {
  model: EditModel;
  alias: string;
  assign: string[];
  stats: StatsByProfessor;
  onClose: () => void;
  onPreview: (move: Move | null) => void;
  onMove: (move: Move) => void;
}

/** The classes one professor could take over, the ones that break nothing first */
export const TakePanel = memo(function TakePanel({
  model, alias, assign, stats, onClose, onPreview, onMove,
}: TakePanelProps): JSX.Element {
  const professor = model.professorByAlias.get(alias)!;
  const before = stats.get(alias)!;
  const items = useMemo(
    () => takeItems(model, assign, stats, alias),
    [model, assign, stats, alias],
  );

  return (
    <>
      <PanelHead title={`Turmas que ${alias} pode assumir`}>
        <Sub>
          Hoje: {before.total} h (mín {professor.annualMin}
          {professor.max_overload ? `, máx ${professor.maxLoad}` : ''}) · W {fmt(before.W, DIGITS)} · N{' '}
          {nTerms(before)}
        </Sub>
        <chakra.span display="flex" gap="8px" mt="6px">
          <ToolButton onClick={onClose}>Fechar</ToolButton>
        </chakra.span>
      </PanelHead>
      {items.map(item => {
        const c = model.classes[item.cls];
        const facts = [
          <>{alias}: {before.total} → <NewFigure>{item.taker.total} h</NewFigure></>,
          <>W → <NewFigure>{fmt(item.taker.W, DIGITS)}</NewFigure></>,
        ];
        if (nTerms(item.taker) !== nTerms(before)) facts.push(<>N → <NewFigure>{nTerms(item.taker)}</NewFigure></>);
        return (
          <CandidateButton
            key={item.cls}
            head={
              <>
                <chakra.span fontWeight="650">{c.label}</chakra.span>
                <chakra.span fontSize={FONT_SIZE.xs} color="fg.muted">
                  S{c.semester} · {c.hours} h · peso {item.weight} · hoje com {item.holder}
                </chakra.span>
              </>
            }
            apply={`Tirar de ${item.holder}`}
            facts={facts}
            issues={item.fresh.length > 0 && (
              <chakra.span display="flex" flexWrap="wrap" gap="6px">
                {item.fresh.map(problem => (
                  <IssueChip key={`${problem.who}-${problem.key}`} problem={problem} who={problem.who} />
                ))}
              </chakra.span>
            )}
            move={{ cls: item.cls, from: item.holder, to: alias }}
            onPreview={onPreview}
            onApply={onMove}
          />
        );
      })}
      {!items.length && <Note>Nenhuma turma livre para a qual este professor tenha peso.</Note>}
    </>
  );
});
