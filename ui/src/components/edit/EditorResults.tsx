import { memo, startTransition, useEffect, useMemo, useState, type JSX, type Ref } from 'react';
import { Box, Button, Spinner, Text, VStack } from '@chakra-ui/react';
import { validationProblems } from '@/api/client';
import { ProblemBanner } from '@/components/ProblemBanner';
import { EvaluationReports } from '@/components/results/EvaluationReports';
import { describeException } from '@/utils/apiError';
import type { ChartsExporter } from '@/utils/chartExport';
import { countLabel } from '@/utils/edit/format';
import type { ErrorLocation } from '@/utils/errorLocation';
import type { ApiProblem, EvaluationResponse } from '@/types/solver';

type Load =
  | { status: 'loading' }
  | { status: 'ready'; result: EvaluationResponse }
  | { status: 'failed'; message: string; problems: ApiProblem[] | null };

const LOADING: Load = { status: 'loading' };

interface EditorResultsProps {
  /** `false` enquanto a aba está oculta; só a aba visível pede avaliação */
  active: boolean;
  assign: string[];
  /** Violações R3–R7; com alguma, a avaliação nem é pedida */
  problems: number;
  evaluate: (assign: string[]) => Promise<EvaluationResponse>;
  onProblems: () => void;
  onGoTo: (location: ErrorLocation) => void;
  chartsRef?: Ref<ChartsExporter>;
}

/** Planilhas e gráficos da solução em edição, como a aba de avaliação os mostra */
export const EditorResults = memo(function EditorResults({
  active, assign, problems, evaluate, onProblems, onGoTo, chartsRef,
}: EditorResultsProps): JSX.Element {
  const [outcome, setOutcome] = useState<{ assign: string[]; load: Load } | null>(null);

  useEffect(() => {
    if (!active || problems > 0) return;
    let subscribed = true;
    evaluate(assign).then(
      result => {
        if (!subscribed) return;
        // A avaliação em cache devolve a mesma resposta ao voltar à aba; um objeto novo
        // re-renderizaria os relatórios no meio da transição.
        startTransition(() => setOutcome(previous => (
          previous?.assign === assign && previous.load.status === 'ready' && previous.load.result === result
            ? previous
            : { assign, load: { status: 'ready', result } }
        )));
      },
      (error: unknown) => {
        if (!subscribed) return;
        setOutcome({
          assign,
          load: { status: 'failed', message: describeException(error), problems: validationProblems(error) },
        });
      },
    );
    return () => {
      subscribed = false;
    };
  }, [active, problems, assign, evaluate]);

  const load: Load = outcome?.assign === assign ? outcome.load : LOADING;
  // Re-renderizar os relatórios leva centenas de ms: a cada troca de aba, a transição acabaria
  // antes do primeiro quadro.
  const reports = useMemo(() => load.status === 'ready' && (
    <VStack align="stretch" gap={5} animation="edit-fade-in 140ms ease-out">
      <EvaluationReports result={load.result} chartsKey="edit_charts" chartsRef={chartsRef} />
    </VStack>
  ), [load, chartsRef]);

  return (
    <Box maxW="1600px" mx="auto" px={{ base: '16px', md: '24px' }} py="20px">
      {problems > 0 && (
        <Box display="grid" gap={4} justifyItems="start" maxW="640px" animation="edit-fade-in 140ms ease-out">
          <Text color="fg.muted">
            Esta solução viola {countLabel(problems, 'restrição', 'restrições')} (R3–R7).
            Planilhas e gráficos só existem para uma solução sem violações.
          </Text>
          <Button size="sm" variant="outline" onClick={onProblems}>Ver problemas</Button>
        </Box>
      )}
      {problems === 0 && load.status === 'loading' && (
        <Box display="grid" placeItems="center" gap={3} py={16}>
          <Spinner className="edit-spinner" size="lg" color="brand.solid" />
          <Text color="fg.muted">Avaliando a solução…</Text>
        </Box>
      )}
      {problems === 0 && load.status === 'failed' && (
        <ProblemBanner
          title="Não foi possível avaliar a solução"
          error={load.message}
          problems={load.problems}
          onGoTo={onGoTo}
        />
      )}
      {problems === 0 && reports}
    </Box>
  );
});
