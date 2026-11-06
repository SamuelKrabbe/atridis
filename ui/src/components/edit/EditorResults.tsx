import { useEffect, useState, type JSX, type Ref } from 'react';
import { Box, Button, CloseButton, Dialog, Portal, Spinner, Text, VStack } from '@chakra-ui/react';
import { validationProblems } from '@/api/client';
import type { EditorView } from '@/components/edit/EditorTopBar';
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
  open: boolean;
  view: EditorView;
  /** Atribuição da versão exibida */
  assign: string[];
  /** Violações R3–R7 da versão exibida; com alguma, a avaliação nem é pedida */
  problems: number;
  evaluate: (assign: string[]) => Promise<EvaluationResponse>;
  onProblems: () => void;
  onClose: () => void;
  onGoTo: (location: ErrorLocation) => void;
  chartsRef?: Ref<ChartsExporter>;
}

/** Planilhas e gráficos da versão exibida, como a aba de avaliação os mostra */
export function EditorResults({
  open, view, assign, problems, evaluate, onProblems, onClose, onGoTo, chartsRef,
}: EditorResultsProps): JSX.Element {
  const [outcome, setOutcome] = useState<{ assign: string[]; load: Load } | null>(null);

  useEffect(() => {
    if (!open || problems > 0) return;
    let subscribed = true;
    evaluate(assign).then(
      result => {
        if (subscribed) setOutcome({ assign, load: { status: 'ready', result } });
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
  }, [open, problems, assign, evaluate]);

  const load: Load = outcome?.assign === assign ? outcome.load : LOADING;
  const version = view === 'edit' ? 'Editada' : 'Original';

  return (
    <Dialog.Root
      open={open} size="cover" scrollBehavior="inside" closeOnInteractOutside={false}
      lazyMount unmountOnExit
      onOpenChange={details => { if (!details.open) onClose(); }}
    >
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner>
          <Dialog.Content bg="bg.panel" borderRadius="xl">
            <Dialog.Header>
              <Dialog.Title>Resultados da versão {version}</Dialog.Title>
            </Dialog.Header>
            <Dialog.Body>
              {problems > 0 && (
                <Box display="grid" gap={4} justifyItems="start" maxW="640px">
                  <Text color="fg.muted">
                    A versão {version} viola {countLabel(problems, 'restrição', 'restrições')} (R3–R7).
                    Planilhas e gráficos só existem para uma solução sem violações.
                  </Text>
                  <Button size="sm" variant="outline" onClick={onProblems}>Ver problemas</Button>
                </Box>
              )}
              {problems === 0 && load.status === 'loading' && (
                <Box display="grid" placeItems="center" gap={3} py={16}>
                  <Spinner size="lg" color="brand.solid" />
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
              {problems === 0 && load.status === 'ready' && (
                <VStack align="stretch" gap={5}>
                  <EvaluationReports result={load.result} chartsKey="edit_charts" chartsRef={chartsRef} />
                </VStack>
              )}
            </Dialog.Body>
            <Dialog.CloseTrigger asChild>
              <CloseButton size="sm" aria-label="Fechar" />
            </Dialog.CloseTrigger>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}
