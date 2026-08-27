import { useEffect, useRef } from 'react';
import { Box, HStack, Text, Button } from '@chakra-ui/react';
import { Upload } from 'lucide-react';
import { useData } from '@/hooks/useData';
import { parseCSV, readFileAsText } from '@/utils/csv';
import { PageShell } from '@/components/PageShell';
import { buildEligibilityFromCSV } from '@/utils/eligibility';

/**
 * A cell to open, named by alias: this grid follows the Professors and Disciplines lists,
 * whose order the eligibility CSV need not share, so a line number would land wrong.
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
    const text = await readFileAsText(file);
    const rows = parseCSV<Record<string, unknown>>(text);
    setEligibility(buildEligibilityFromCSV(rows));
    e.target.value = '';
  };

  const totalAssignments = profKeys.reduce((acc, p) => acc + Object.keys(eligibility[p] || {}).length, 0);

  // Written straight to the DOM: a transient mark, not state the grid renders from. A new
  // request object, not new aliases, is what asks for one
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

    // The grid mounts with the tab switch, so its cells exist only after paint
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
    <PageShell title="Eligibility Matrix" description="Click any cell to toggle teaching eligibility. Green ✓ = eligible.">
      <HStack
        gap={3} px={3} py={2}
        bg="bg.subtle" border="1px solid" borderColor="border"
        borderRadius="md" mb={4} flexWrap="wrap"
      >
        <Text fontSize="xs" color="fg.muted" fontFamily="mono" flexShrink={0}>eligibility.csv</Text>
        <Button size="xs" variant="outline" onClick={() => fileRef.current?.click()}>
          <Upload size={12} /> Choose file
        </Button>
        <input ref={fileRef} type="file" accept=".csv" style={{ display: 'none' }} onChange={handleImport} />
        <Text fontSize="xs" fontFamily="mono" color="fg.muted" ml="auto">
          {totalAssignments} eligible · {profKeys.length} profs · {discKeys.length} disciplines
        </Text>
      </HStack>

      {profKeys.length === 0 || discKeys.length === 0 ? (
        <Box textAlign="center" py={12} color="fg.muted" fontSize="sm">
          Add professors and disciplines first, or import the CSV directly.
        </Box>
      ) : (
        <Box 
          border="1px solid" 
          borderColor="border" 
          borderRadius="lg" 
          overflow="hidden"
          display="flex"
          flexDirection="column"
          maxHeight="calc(100vh - 250px)"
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
                {profKeys.map(prof => (
                  <tr key={prof}>
                    <td className="sticky-col" style={{ position: 'sticky', left: 0, zIndex: 1 }}>
                      {prof}
                    </td>
                    {discKeys.map(disc => {
                      const yes = eligibility[prof]?.[disc] === 1;
                      return (
                        <td
                          key={disc}
                          id={cellId(prof, disc)}
                          className={yes ? 'cell-yes' : 'cell-no'}
                          onClick={() => toggle(prof, disc)}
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
