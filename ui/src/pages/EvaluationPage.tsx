import { useState, useEffect, useRef, type ReactNode, type ChangeEvent } from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Icon,
} from '@chakra-ui/react';
import { Upload, FileSpreadsheet, Trash2 } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { usePersistentState } from '@/hooks/usePersistentState';
import { useRunOutcome } from '@/hooks/useRunOutcome';
import { useDatasetReadiness } from '@/hooks/useDatasetReadiness';
import { evaluateSolution } from '@/api/client';
import { toaster } from '@/components/ui/toaster-instance';
import { DataReadinessNotice } from '@/components/DataReadinessNotice';
import { ProblemBanner } from '@/components/ProblemBanner';
import type { PendingJump } from '@/components/ProblemList';
import type { ErrorLocation } from '@/utils/errorLocation';
import type { EvaluationResponse } from '@/types/solver';
import { EvaluationResultPanel } from '@/components/results/EvaluationResultPanel';
import { formatFixed } from '@/utils/numberFormat';

// O File enviado não sobrevive a um recarregamento, então seus resultados também não.
if (typeof window !== 'undefined') {
  const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
  if (nav?.type === 'reload') {
    Object.keys(sessionStorage).forEach((key) => {
      if (key.startsWith('eval_')) sessionStorage.removeItem(key);
    });
  }
}

// O seletor devolve um File novo para um arquivo já escolhido; comparar por referência falha.
function fileIdentity(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

function ClassLabel({ children }: { children: ReactNode }) {
  return (
    <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wide" color="fg.label" fontWeight="label" mb={2}>
      {children}
    </Text>
  );
}

interface EvaluationPageProps {
  onGoTo: (location: ErrorLocation) => void;
  pendingJump: PendingJump;
}

/** Avalia uma solução enviada. Escolher o arquivo inicia a avaliação; não há botão. */
export function EvaluationPage({ onGoTo, pendingJump }: EvaluationPageProps) {
  const dataset = useData();

  const [loading, setLoading] = useState(false);
  const [solutionFile, setSolutionFile] = useState<File | null>(null);
  const [showLogs, setShowLogs] = usePersistentState<boolean>('eval_show_logs', false);

  const {
    result, error, problems, anchor, reset, succeed, fail,
  } = useRunOutcome<EvaluationResponse>('eval');
  const readiness = useDatasetReadiness('eval_run_attempted');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Arquivo já avaliado: a avaliação automática dispara uma vez por escolha.
  const evaluatedKeyRef = useRef<string | null>(null);
  const runRef = useRef<(file: File) => void>(() => {});

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    if (input.files && input.files[0]) {
      readiness.markRunAttempted();
      setSolutionFile(input.files[0]);
      reset();

      // Aqui e não num efeito: um toast criado na fase de commit faz o React dar flush no meio da
      // renderização.
      if (readiness.incomplete) {
        toaster.create({
          title: "Faltam dados de entrada",
          description: "A avaliação pontua a solução contra os dados de entrada (professores, "
            + "disciplinas, turmas, elegibilidade), que ainda não foram carregados. Carregue-os "
            + "e a avaliação começa sozinha.",
          type: "warning",
          duration: 7000,
          closable: true,
        });
      }
    }
    // Zerado para que escolher de novo o arquivo removido dispare `change`
    input.value = '';
  };

  const clearFile = (): void => {
    evaluatedKeyRef.current = null;
    setSolutionFile(null);
    reset();
  };

  const runEvaluation = async (file: File): Promise<void> => {
    setLoading(true);
    reset();

    try {
      succeed(await evaluateSolution(dataset, file));
    } catch (e: unknown) {
      fail(e);
    } finally {
      setLoading(false);
    }
  };

  // Antes do efeito que dispara a avaliação, para o ref estar atualizado quando ele rodar
  useEffect(() => {
    runRef.current = (file: File) => { void runEvaluation(file); };
  });

  // Um arquivo escolhido antes dos dados espera por eles, mas só enquanto a página está
  // montada: App.tsx a desmonta na troca de aba e a escolha se perde.
  useEffect(() => {
    if (!solutionFile || readiness.incomplete) return;
    const key = fileIdentity(solutionFile);
    if (evaluatedKeyRef.current === key) return;
    evaluatedKeyRef.current = key;
    runRef.current(solutionFile);
  }, [solutionFile, readiness.incomplete]);

  return (
    <Box px={6} py={3} maxW="1800px">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={4}>Avaliação de solução</Heading>

      <Separator mb={6} />

      <ClassLabel>Arquivo da solução</ClassLabel>
      <Box bg="bg.subtle" border="1px dashed" borderColor="border.emphasized" borderRadius="md" p={6} mb={6} textAlign="center">
        <input
          type="file"
          accept=".csv"
          ref={fileInputRef}
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        {!solutionFile ? (
          <VStack gap={2}>
            <Icon as={Upload} boxSize={8} color="fg.muted" />
            <Text fontSize="sm" fontWeight="500">Selecione o CSV da solução</Text>
            <Button size="sm" variant="outline" mt={2} onClick={() => fileInputRef.current?.click()}>
              Escolher arquivo
            </Button>
          </VStack>
        ) : (
          <HStack justify="space-between" bg="bg.panel" p={3} borderRadius="md" border="1px solid" borderColor="border">
            <HStack gap={3}>
              <Icon as={FileSpreadsheet} boxSize={6} color="green.500" />
              <VStack align="start" gap={0}>
                <Text fontSize="sm" fontWeight="600">{solutionFile.name}</Text>
                <Text fontSize="xs" color="fg.muted">{formatFixed(solutionFile.size / 1024, 1)} KB</Text>
              </VStack>
            </HStack>
            <HStack gap={3}>
              {loading && (
                <HStack gap={2} color="fg.muted">
                  <Spinner size="sm" />
                  <Text fontSize="sm">Avaliando…</Text>
                </HStack>
              )}
              {!loading && readiness.incomplete && (
                <Text fontSize="sm" color="orange.600">
                  Aguardando os dados de entrada
                </Text>
              )}
              <Button size="sm" variant="ghost" colorPalette="red" onClick={clearFile} disabled={loading}>
                <Trash2 size={16} />
              </Button>
            </HStack>
          </HStack>
        )}
      </Box>

      {readiness.show && <DataReadinessNotice issues={readiness.issues} action="a avaliação" />}

      <div ref={anchor} style={{ paddingBottom: '1px' }} />

      {result && (
        <EvaluationResultPanel
          result={result}
          showLogs={showLogs}
          onToggleLogs={() => setShowLogs(prev => !prev)}
        />
      )}

      <ProblemBanner
        title={`${problems?.length ?? 0} violação(ões) de restrição ou erro(s) encontrado(s)`}
        error={error}
        problems={problems}
        onGoTo={onGoTo}
        pendingJump={pendingJump}
      />
    </Box>
  );
}
