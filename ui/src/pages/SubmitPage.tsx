import { useState } from 'react';
import {
  Box, VStack, HStack, Heading, Text, Input, Button,
  Spinner, Badge, Separator, Grid, GridItem,
} from '@chakra-ui/react';
import { toaster } from "../components/ui/toaster"
import { Play, Download, Copy, CheckCircle, XCircle, Check } from 'lucide-react';
import { useData } from '../hooks/useData';
import { toCSV } from '../utils/csv';
import type { CanTeachMatrix } from '../types';

const API_URL = import.meta.env.VITE_API_URL;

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
  const { professors, disciplines, classes, preferences, canTeach } = useData();
  const [url, setUrl] = useState(`${API_URL}/solve`);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [isCopied, setIsCopied] = useState(false);
  const [isExported, setIsExported] = useState(false);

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

      const resp = await fetch(url, { method: 'POST', body: formData });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}: ${resp.statusText}`);
      const json = await resp.json();
      setResult(JSON.stringify(json, null, 2));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = () => {
    const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
    navigator.clipboard.writeText(text);
    
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);

    toaster.create({
      title: "Copied to clipboard",
      type: "success",
      duration: 2000,
      closable: true,
    });
  };

  const handleExportCSV = () => {
    try {
      const data = typeof result === 'string' ? JSON.parse(result) : result;
      const solution = data?.solution;

      if (!Array.isArray(solution) || solution.length === 0) {
        alert("No solution data found to export.");
        return;
      }

      const headers = Object.keys(solution[0]);
      
      const csvRows = [
        headers.join(','),
        ...solution.map(row => 
          headers.map(header => {
            const value = row[header] ?? '';
            // Escape double quotes and wrap in quotes if contains commas or newlines
            const stringValue = String(value).replace(/"/g, '""');
            return stringValue.includes(',') || stringValue.includes('\n') || stringValue.includes('"') 
              ? `"${stringValue}"` 
              : stringValue;
          }).join(',')
        )
      ];

      const csvContent = csvRows.join('\n');
      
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

      const status = data.final_status || 'export';
      const exportFileName = `solution_${status}_${dateTimeStr}.csv`;
      link.download = exportFileName;
      
      document.body.appendChild(link);
      link.click();
      
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setIsExported(true);
          setTimeout(() => setIsExported(false), 2000);

          toaster.create({
            title: "CSV Exported Successfully",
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
      <Heading size="xl" className="font-serif" letterSpacing="-0.03em" mb={1}>Run Solver</Heading>
      <Text fontSize="sm" color="fg.muted" mb={6}>
        Sends all five datasets as <Badge variant="subtle" fontFamily="mono" size="sm">multipart/form-data</Badge> to the API's endpoint.
        The API receives each as a named CSV file.
      </Text>

      {/* URL input */}
      <Box mb={5}>
        <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wide" color="fg.muted" mb={1}>
          API endpoint
        </Text>
        <Input
          fontFamily="mono" fontSize="sm" size="md"
          value={url} onChange={e => setUrl(e.target.value)}
          placeholder={`${API_URL}/solve`}
        />
      </Box>

      <Separator mb={5} />

      {/* Data summary */}
      <Text fontSize="xs" fontFamily="mono" textTransform="uppercase" letterSpacing="wide" color="fg.muted" mb={3}>
        Payload preview
      </Text>
      <Grid templateColumns="1fr 1fr" gap={2} mb={5}>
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
        colorPalette="blue" size="lg" width="100%"
        onClick={handleRun} disabled={loading}
      >
        {loading ? <><Spinner size="sm" /> Running Solver…</> : <><Play size={15} /> Run Solver</>}
      </Button>

      {/* Result */}
      {result && (
        <Box mt={4} border="1px solid" borderColor="green.300" borderRadius="md" overflow="hidden">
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
                  <HStack gap={1}><Copy size={11} /> <span>Copy JSON</span></HStack>
                )}
              </Button>
              
              <Button
                size="xs" 
                variant={isExported ? "solid" : "ghost"}
                colorScheme={isExported ? "green" : "gray"}
                color={isExported ? "green.600" : "inherit"}
                bg={isExported ? "green.100" : "transparent"}
                onClick={handleExportCSV}
              >
                {isExported ? (
                  <HStack gap={1}><Check size={11} /> <span>Exported!</span></HStack>
                ) : (
                  <HStack gap={1}><Download size={11} /> <span>Export CSV</span></HStack>
                )}
              </Button>
            </HStack>
          </HStack>
          
          <Box
            as="pre" p={3} fontSize="xs" fontFamily="mono"
            color="fg.muted" maxH="320px" overflow="auto"
            whiteSpace="pre-wrap"
          >
            {typeof result === 'string' ? result : JSON.stringify(result, null, 2)}
          </Box>
        </Box>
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
