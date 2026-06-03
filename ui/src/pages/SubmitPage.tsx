import { useState } from 'react';
import {
  Box, VStack, HStack, Heading, Text, Button,
  Spinner, Separator, Grid, GridItem,
  Card,
  SimpleGrid,
  Badge,
  Collapsible,
} from '@chakra-ui/react';
import { toaster } from "../components/ui/toaster"
import { Play, Download, Copy, CheckCircle, XCircle, CheckCircle2, Check, ChevronDown } from 'lucide-react';
import { useData } from '../hooks/useData';
import { toCSV } from '../utils/csv';
import type { CanTeachMatrix } from '../types';

// const API_URL = import.meta.env.VITE_API_URL;

type SolverResponse = {
  status: string;
  solver_time: string;
  solution: {
    format: "csv" | "json";
    content: string | Record<string, unknown>[];
  };
};

function buildCanTeachCSV(matrix: CanTeachMatrix, profKeys: string[], discKeys: string[]): string {
  const header = ['', ...discKeys].join(',');
  const rows = profKeys.map(prof => {
    const cells = discKeys.map(d => (matrix[prof]?.[d] === 1 ? 1 : ''));
    return [prof, ...cells].join(',');
  });
  return [header, ...rows].join('\n');
}

function downloadBlob(content: string, filename: string) {
  const blob = new Blob([content], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function SubmitPage() {
  // const SOLVER_ENDPOINT = `${API_URL}/solve`;
  const SOLVER_ENDPOINT = "/api/solve";
  const { professors, disciplines, classes, preferences, canTeach } = useData();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SolverResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [isCopied, setIsCopied] = useState(false);
  const [isDownloaded, setIsDownloaded] = useState(false);

  const profKeys = professors.map(p => p.Abreviação).filter(Boolean);
  const discKeys = disciplines.map(d => d.Abreviação).filter(Boolean);

  const canTeachCSV = buildCanTeachCSV(canTeach, profKeys, discKeys);

  const datasets = [
    { label: 'Professors', csv: toCSV(professors), filename: 'professors.csv', count: professors.length },
    { label: 'Disciplines', csv: toCSV(disciplines), filename: 'disciplines.csv', count: disciplines.length },
    { label: 'Classes', csv: toCSV(classes), filename: 'classes.csv', count: classes.length },
    { label: 'Preferences', csv: toCSV(preferences), filename: 'preferences.csv', count: preferences.length },
    { label: 'Can-Teach', csv: canTeachCSV, filename: 'can_teach_bin_matrix.csv', count: `${profKeys.length}×${discKeys.length}` },
  ];

  const handleRun = async () => {
    setLoading(true);
    setResult(null);
    setError(null);
    try {
      const formData = new FormData();
      const toBlob = (csv: string) => new Blob([csv], { type: 'text/csv' });
      formData.append('professors',            toBlob(toCSV(professors)),  'professors.csv');
      formData.append('disciplines',           toBlob(toCSV(disciplines)), 'disciplines.csv');
      formData.append('classes',               toBlob(toCSV(classes)),     'classes.csv');
      formData.append('preferences',           toBlob(toCSV(preferences)), 'preferences.csv');
      formData.append('can_teach_bin_matrix',  toBlob(canTeachCSV),        'can_teach_bin_matrix.csv');

      const resp = await fetch(SOLVER_ENDPOINT, { method: 'POST', body: formData });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
      const data: SolverResponse = await resp.json();
      setResult(data);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    if (!result) return;

    navigator.clipboard.writeText(
      JSON.stringify(result, null, 2)
    );
    
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);

    toaster.create({
      title: "Copied to clipboard",
      type: "success",
      duration: 2000,
      closable: true,
    });
  };

  const handleDownloadCSV = () => {
    try {
      if (!result) return;

      let csvContent: string;

      if (result.solution.format === "csv") {
        csvContent = result.solution.content as string;
      } else {
        const rows = result.solution.content as Record<string, unknown>[];

        if (!rows.length) return;

        const headers = Object.keys(rows[0]);

        csvContent = [
          headers.join(","),
          ...rows.map(row =>
            headers.map(h => row[h] ?? "").join(",")
          ),
        ].join("\n");
      }
      
      // Add UTF-8 BOM (\uFEFF) so Excel opens accented Portuguese text perfectly
      const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      
      // Create a temporary link element and click it to trigger the download
      const link = document.createElement('a');
      link.href = url;

      const now = new Date();
      const year = now.getFullYear();
      const month = String(now.getMonth() + 1).padStart(2, '0');
      const day = String(now.getDate()).padStart(2, '0');
      const hours = String(now.getHours()).padStart(2, '0');
      const minutes = String(now.getMinutes()).padStart(2, '0');
      const seconds = String(now.getSeconds()).padStart(2, '0');
      const dateTimeStr = `${year}_${month}_${day}_${hours}_${minutes}_${seconds}`;

      const status = result.status || 'export';
      const exportFileName = `solution_${status}_${dateTimeStr}.csv`;
      link.download = exportFileName;
      
      document.body.appendChild(link);
      link.click();
      
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setIsDownloaded(true);
          setTimeout(() => setIsDownloaded(false), 2000);

          toaster.create({
            title: "CSV Downloaded Successfully",
            description: `Saved as ${exportFileName}`,
            type: "success",
            duration: 3000,
            closable: true,
          });

    } catch (error) {
      console.error("Failed to export CSV:", error);
      toaster.create({ title: "Error generating CSV", type: "error" });
    }
  };

  return (
    <Box p={6} maxW="auto">
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={1}>Generate Assignment</Heading>
      <Text fontSize="sm" color="fg.muted" mb={6}>
        The optimization model will use the current datasets to generate a feasible or optimal professor assignment.
      </Text>

      <Separator mb={5} />

      {/* Data summary */}
      <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wide" color="fg.muted" mb={3}>
        Dataset Summary
      </Text>
      <Grid templateColumns="1fr 1fr" gap={2}>
        {datasets.map(d => (
          <GridItem key={d.filename}>
            <HStack
              justify="space-between" px={3} py={2}
              bg="bg.subtle" border="1px solid" borderColor="border"
              borderRadius="md"
            >
              <VStack align="start" gap={0}>
                <Text fontSize="xs" color="fg.muted">{d.label}</Text>
                <Text fontSize="sm" fontFamily="mono" fontWeight="500" color="blue.500">{d.count}</Text>
              </VStack>
              <Button
                size="xs" variant="ghost"
                onClick={() => downloadBlob(d.csv, d.filename)}
                title={`Download ${d.filename}`}
              >
                <Download size={12} />
              </Button>
            </HStack>
          </GridItem>
        ))}
      </Grid>

      <Button
        size="lg"
        width="100%"
        my={5}
        colorPalette="blue"
        onClick={handleRun} 
        disabled={loading}
      >
        {loading ? <><Spinner size="sm" /> Generating…</> : <><Play size={16} /> Generate Assignment</>}
      </Button>

      {/* Result */}
      {result && (
        <Card.Root>
          <Card.Body>
            <VStack align="stretch" gap={4}>

              <HStack>
                <CheckCircle2 size={20} />
                <Heading size="md">
                  Assignment Results
                </Heading>
              </HStack>

              <HStack px={3} py={2} bg="green.subtle" justify="space-between">
                <HStack gap={2} color="green.500">
                  <CheckCircle size={14} />
                  <Text fontSize="xs" fontWeight="600">Success</Text>
                </HStack>
                
                <HStack gap={1}>
                  <Button
                    size="xs" 
                    variant={isCopied ? "solid" : "ghost"}
                    colorScheme={isCopied ? "green" : "gray"}
                    color={isCopied ? "green.600" : "inherit"}
                    bg={isCopied ? "green.100" : "transparent"}
                    onClick={handleCopy}
                  >
                    {isCopied ? (
                      <HStack gap={1}><Check size={11} /> <span>Copied!</span></HStack>
                    ) : (
                      <HStack gap={1}><Copy size={11} /> <span>Copy response</span></HStack>
                    )}
                  </Button>
                  
                  <Button
                    size="xs" 
                    variant={isDownloaded ? "solid" : "ghost"}
                    colorScheme={isDownloaded ? "green" : "gray"}
                    color={isDownloaded ? "green.600" : "inherit"}
                    bg={isDownloaded ? "green.100" : "transparent"}
                    onClick={handleDownloadCSV}
                  >
                    {isDownloaded ? (
                      <HStack gap={1}><Check size={11} /> <span>Downloaded!</span></HStack>
                    ) : (
                      <HStack gap={1}><Download size={11} /> <span>Download CSV</span></HStack>
                    )}
                  </Button>
                </HStack>
              </HStack>

              <SimpleGrid columns={2} gap={4}>
                <Box>
                  <Text fontSize="sm" color="fg.muted">
                    Status
                  </Text>

                  <Badge
                    size="lg"
                    colorPalette={
                      result.status === "OPTIMAL"
                        ? "green"
                        : result.status === "FEASIBLE"
                        ? "blue"
                        : "red"
                    }
                  >
                    {result.status}
                  </Badge>
                </Box>

                <Box>
                  <Text fontSize="sm" color="fg.muted">
                    Solver Time
                  </Text>
                  <Text>
                    {result.solver_time}
                  </Text>
                </Box>

                <Box>
                  <Text fontSize="sm" color="fg.muted">
                    Output Format
                  </Text>
                  <Text>
                    {result.solution.format.toUpperCase()}
                  </Text>
                </Box>
              </SimpleGrid>

              <Separator />

              <Collapsible.Root>
                <Collapsible.Trigger>
                  <HStack>
                    <Text fontSize="sm" color="fg.muted">
                      Technical Details
                    </Text>
                    <ChevronDown />
                  </HStack>
                </Collapsible.Trigger>

                <Collapsible.Content>
                  <Box
                    as="pre"
                    p={4}
                    borderRadius="md"
                    bg="bg.subtle"
                    overflowX="auto"
                    fontSize="sm"
                  >
                    {JSON.stringify(result, null, 2)}
                  </Box>
                </Collapsible.Content>
              </Collapsible.Root>
            </VStack>
          </Card.Body>
        </Card.Root>
      )}

      {error && (
        <Box mt={4} border="1px solid" borderColor="red.300" borderRadius="md" overflow="hidden">
          <HStack px={3} py={2} bg="red.subtle">
            <XCircle size={14} color="var(--chakra-colors-red-500)" />
            <Text fontSize="xs" fontWeight="600" color="red.500">Error</Text>
          </HStack>
          <Box p={3} fontFamily="mono" fontSize="xs" color="red.400">{error}</Box>
        </Box>
      )}
    </Box>
  );
}
