import { useEffect, useRef } from 'react';
import { Box, HStack, Text, Button } from '@chakra-ui/react';
import { Upload } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { readFileAsText } from '@/utils/csv';
import { PageShell } from '@/components/PageShell';
import { toaster } from '@/components/ui/toaster-instance';
import { parseEligibilityCSV } from '@/utils/eligibility';

/**
 * Célula a destacar, por alias e não por linha: a grade segue a ordem de
 * Professores e Disciplinas, que o CSV de elegibilidade pode não seguir.
 */
export interface EligibilityGotoRequest {
  rowKey: string | null;
  colKey: string | null;
}

const HIGHLIGHT_MS = 2000;
const FLAG_CLASS = 'cell-flagged';

function cellId(prof: string, disc: string): string {
  return `elig-${prof}-${disc}`;
}

function headerId(disc: string): string {
  return `elig-head-${disc}`;
}

export function EligibilityPage({ goto = null }: { goto?: EligibilityGotoRequest | null }) {
  const { eligibility, setEligibility, professors, disciplines } = useData();
  const fileRef = useRef<HTMLInputElement>(null);

  const profKeys = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys = disciplines.map(d => d.Abreviação).filter(Boolean);

  const toggle = (prof: string, disc: string) => {
    setEligibility(prev => {
      const next = { ...prev, [prof]: { ...(prev[prof] || {}) } };
      if (next[prof][disc]) {
        const updated = { ...next[prof] };
        delete updated[disc];
        next[prof] = updated;
      } else {
        next[prof][disc] = 1;
      }
      return next;
    });
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setEligibility(parseEligibilityCSV(await readFileAsText(file)));
    } catch (error) {
      toaster.create({
        title: 'Não foi possível importar a elegibilidade',
        description: error instanceof Error ? error.message : 'Arquivo ilegível.',
        type: 'error',
      });
    } finally {
      e.target.value = '';
    }
  };

  const moveFocus = (e: React.KeyboardEvent<HTMLElement>, profIndex: number, discIndex: number) => {
    const steps: Record<string, [number, number]> = {
      ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1],
    };
    const step = steps[e.key];
    if (!step) return;
    const prof = profKeys[profIndex + step[0]];
    const disc = discKeys[discIndex + step[1]];
    if (prof === undefined || disc === undefined) return;
    e.preventDefault();
    document.getElementById(cellId(prof, disc))?.focus();
  };

  const totalAssignments = profKeys.reduce((acc, p) => acc + Object.keys(eligibility[p] || {}).length, 0);

  // Destaque gravado direto no DOM; dispara a cada objeto de pedido novo, mesmo com aliases iguais.
  useEffect(() => {
    if (!goto || (!goto.rowKey && !goto.colKey)) return;

    const ids: string[] = [];
    if (goto.rowKey && goto.colKey) {
      ids.push(cellId(goto.rowKey, goto.colKey));
    } else if (goto.rowKey) {
      discKeys.forEach(disc => ids.push(cellId(goto.rowKey as string, disc)));
    } else if (goto.colKey) {
      ids.push(headerId(goto.colKey));
      profKeys.forEach(prof => ids.push(cellId(prof, goto.colKey as string)));
    }

    // A grade monta junto com a troca de aba: suas células só existem após a pintura.
    let flagged: HTMLElement[] = [];
    const frame: number = window.requestAnimationFrame(() => {
      flagged = ids
        .map(id => document.getElementById(id))
        .filter((cell): cell is HTMLElement => cell !== null);
      flagged.forEach(cell => cell.classList.add(FLAG_CLASS));
      flagged[0]?.scrollIntoView({ block: 'center', inline: 'center' });
    });
    const timer: number = window.setTimeout(
      () => flagged.forEach(cell => cell.classList.remove(FLAG_CLASS)),
      HIGHLIGHT_MS
    );

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      flagged.forEach(cell => cell.classList.remove(FLAG_CLASS));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goto]);

  return (
    <PageShell title="Matriz de elegibilidade" fill>
      <HStack
        gap={3} px={3} py={2}
        bg="bg.panel" border="1px solid" borderColor="border"
        borderRadius="md" mb={4} flexWrap="wrap"
      >
        <Text fontSize="xs" color="fg.muted" fontFamily="mono" flexShrink={0}>eligibility.csv</Text>
        <Button size="xs" variant="outline" onClick={() => fileRef.current?.click()}>
          <Upload size={12} /> Importar CSV
        </Button>
        <input ref={fileRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={handleImport} />
        <Text fontSize="xs" fontFamily="mono" color="fg.muted" ml="auto">
          {totalAssignments} elegíveis · {profKeys.length} professores · {discKeys.length} disciplinas
        </Text>
      </HStack>

      {profKeys.length === 0 || discKeys.length === 0 ? (
        <Box textAlign="center" py={12} color="fg.muted" fontSize="sm">
          Adicione professores e disciplinas primeiro, ou importe o CSV diretamente.
        </Box>
      ) : (
        <Box 
          border="1px solid" 
          borderColor="border" 
          borderRadius="lg" 
          overflow="hidden"
          display="flex"
          flexDirection="column"
          // Base em px pelo mesmo motivo do contêiner de rolagem do DataTable.
          flex="1 1 0px"
          minHeight="240px"
        >
          <Box 
            className="matrix-wrap" 
            overflow="auto"
            flex={1}
            minHeight={0}
          >
            <table className="matrix-table" style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0 }}>
              <thead>
                <tr>
                  <th className="sticky-col" style={{ minWidth: 120, position: 'sticky', top: 0, left: 0, zIndex: 3 }}>
                    Prof \ Disc
                  </th>
                  {discKeys.map(d => (
                    <th
                      key={d}
                      id={headerId(d)}
                      style={{ position: 'sticky', top: 0, zIndex: 2 }}
                    >
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {profKeys.map((prof, profIndex) => (
                  <tr key={prof}>
                    <td className="sticky-col" style={{ position: 'sticky', left: 0, zIndex: 1 }}>
                      {prof}
                    </td>
                    {discKeys.map((disc, discIndex) => {
                      const yes = eligibility[prof]?.[disc] === 1;
                      return (
                        <td
                          key={disc}
                          id={cellId(prof, disc)}
                          className={yes ? 'cell-yes' : 'cell-no'}
                          role="checkbox"
                          aria-checked={yes}
                          aria-label={`${prof}, ${disc}`}
                          tabIndex={profIndex === 0 && discIndex === 0 ? 0 : -1}
                          onClick={() => toggle(prof, disc)}
                          onKeyDown={e => {
                            if (e.key === ' ' || e.key === 'Enter') {
                              e.preventDefault();
                              toggle(prof, disc);
                            } else {
                              moveFocus(e, profIndex, discIndex);
                            }
                          }}
                          title={`${prof} → ${disc}`}
                        >
                          {yes ? '✓' : '·'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </Box>
        </Box>
      )}
    </PageShell>
  );
}
