import { useRef, useState, type JSX } from 'react';
import { Box, HStack, VStack, Text, Button, Icon, Menu, Portal } from '@chakra-ui/react';
import { Download } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { useColorMode } from '@/hooks/useColorMode';
import { FLAVORS } from '@/theme/flavors';
import { seriesColor } from '@/theme/chartColors';
import { seriesKey } from '@/utils/histograms';
import { downloadChartPNG, downloadChartSVG } from '@/utils/chartExport';
import { toaster } from '@/components/ui/toaster-instance';
import { timestamp } from '@/utils/solverResult';

interface TooltipPayloadEntry {
  name?: string | number;
  value?: string | number;
  color?: string;
}

function ChartTooltip({
  active,
  payload,
  label,
  axisLabel,
  surface,
  border,
  ink,
  inkMuted,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  label?: string | number;
  axisLabel: string;
  surface: string;
  border: string;
  ink: string;
  inkMuted: string;
}): JSX.Element | null {
  if (!active || !payload?.length) return null;

  return (
    <Box
      bg={surface}
      border="1px solid"
      borderColor={border}
      borderRadius="md"
      px={3}
      py={2}
      boxShadow="md"
    >
      <Text fontSize="xs" color={inkMuted} fontFamily="mono" mb={1}>
        {axisLabel} = {label}
      </Text>
      {payload.map((entry, idx) => (
        <HStack key={idx} gap={2} align="center">
          <Box w="8px" h="8px" borderRadius="2px" bg={entry.color} flexShrink={0} />
          <Text fontSize="xs" color={ink}>
            {payload.length > 1 ? `${entry.name}: ` : ''}
            <strong>{entry.value}</strong> professor{entry.value === 1 ? '' : 's'}
          </Text>
        </HStack>
      ))}
    </Box>
  );
}

/**
 * The `<svg>` holding the plot itself.
 *
 * Recharts draws every legend icon as its own `svg.recharts-surface`, and those
 * come first in the document, so taking the first match exports a 9px square.
 * The plot is simply the biggest of them.
 */
function findPlotSurface(container: HTMLElement | null): SVGSVGElement | null {
  if (!container) return null;
  const surfaces = Array.from(container.querySelectorAll<SVGSVGElement>('svg.recharts-surface'));
  let plot: SVGSVGElement | null = null;
  let largest = 0;

  for (const surface of surfaces) {
    const { width, height } = surface.getBoundingClientRect();
    if (width * height > largest) {
      largest = width * height;
      plot = surface;
    }
  }
  return plot;
}

interface HistogramChartProps {
  title: string;
  caption: string;
  axisLabel: string;
  rows: Record<string, string | number>[];
  /** One bar group member per name, in the order the colors are assigned. */
  seriesNames: string[];
  filenameBase: string;
}

export function HistogramChart({
  title,
  caption,
  axisLabel,
  rows,
  seriesNames,
  filenameBase,
}: HistogramChartProps): JSX.Element {
  const { flavor, resolved } = useColorMode();
  const palette = FLAVORS[flavor].palette;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);

  const ink = palette.text;
  const inkMuted = palette.subtext0;
  const grid = palette.surface1;
  const surface = palette.base;

  const handleExport = async (format: 'png' | 'svg'): Promise<void> => {
    const svg = findPlotSurface(containerRef.current);
    if (!svg) return;

    const name = `${filenameBase}_${timestamp()}`;
    const exportCaption = {
      title: `${title} — ${axisLabel}`,
      color: ink,
      mutedColor: inkMuted,
      legend: seriesNames.map((seriesName, idx) => ({
        name: seriesName,
        color: seriesColor(resolved, idx),
      })),
    };
    setExporting(true);
    try {
      if (format === 'svg') {
        downloadChartSVG(svg, name, surface, exportCaption);
      } else {
        await downloadChartPNG(svg, name, surface, exportCaption);
      }
    } catch (e: unknown) {
      toaster.create({
        title: `Could not save the ${format.toUpperCase()}`,
        description: e instanceof Error ? e.message : String(e),
        type: 'error',
        duration: 6000,
        closable: true,
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <Box
      bg="bg.panel"
      border="1px solid"
      borderColor="border"
      borderRadius="md"
      p={4}
      minW={0}
    >
      <HStack justify="space-between" align="start" mb={1} gap={3}>
        <VStack align="start" gap={0.5} minW={0}>
          <Text fontSize="sm" fontWeight="600">{title}</Text>
          <Text fontSize="xs" color="fg.muted">{caption}</Text>
        </VStack>

        <Menu.Root>
          <Menu.Trigger asChild>
            <Button size="xs" variant="ghost" colorPalette="gray" loading={exporting}>
              <Icon as={Download} boxSize={3.5} />
            </Button>
          </Menu.Trigger>
          <Portal>
            <Menu.Positioner>
              <Menu.Content>
                <Menu.Item value="png" onClick={() => void handleExport('png')}>
                  Save as PNG
                </Menu.Item>
                <Menu.Item value="svg" onClick={() => void handleExport('svg')}>
                  Save as SVG
                </Menu.Item>
              </Menu.Content>
            </Menu.Positioner>
          </Portal>
        </Menu.Root>
      </HStack>

      <Box ref={containerRef} h="240px" mt={2}>
        {rows.length === 0 ? (
          <Box h="100%" display="flex" alignItems="center" justifyContent="center">
            <Text fontSize="xs" color="fg.muted">No professors left to chart</Text>
          </Box>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 22, left: 0 }} barGap={2}>
              <CartesianGrid stroke={grid} strokeDasharray="2 4" vertical={false} />
              <XAxis
                dataKey="bin"
                tick={{ fill: inkMuted, fontSize: 11 }}
                stroke={grid}
                tickLine={false}
                label={{
                  value: axisLabel,
                  position: 'insideBottom',
                  offset: -14,
                  fill: inkMuted,
                  fontSize: 11,
                }}
              />
              <YAxis
                allowDecimals={false}
                tick={{ fill: inkMuted, fontSize: 11 }}
                stroke={grid}
                tickLine={false}
                width={34}
              />
              <Tooltip
                cursor={{ fill: grid, fillOpacity: 0.25 }}
                content={
                  <ChartTooltip
                    axisLabel={axisLabel}
                    surface={surface}
                    border={grid}
                    ink={ink}
                    inkMuted={inkMuted}
                  />
                }
              />
              {seriesNames.length > 1 && (
                <Legend
                  verticalAlign="top"
                  align="right"
                  height={24}
                  iconType="square"
                  iconSize={9}
                  wrapperStyle={{ fontSize: 11 }}
                  // Identity is carried by the swatch; the label stays ink, so
                  // it is legible at every series color
                  formatter={(value: string) => (
                    <span style={{ color: inkMuted }}>{value}</span>
                  )}
                />
              )}
              {seriesNames.map((name, idx) => (
                <Bar
                  key={name}
                  dataKey={seriesKey(idx)}
                  name={name}
                  fill={seriesColor(resolved, idx)}
                  radius={[4, 4, 0, 0]}
                  maxBarSize={38}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        )}
      </Box>
    </Box>
  );
}
