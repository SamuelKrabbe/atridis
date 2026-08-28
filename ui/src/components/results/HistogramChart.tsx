import { useRef, useState, type JSX } from 'react';
import { Box, HStack, VStack, Text, Button, Icon } from '@chakra-ui/react';
import { Download } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';
import { useColorMode } from '@/hooks/useColorMode';
import { FLAVORS } from '@/theme/flavors';
import { seriesColor } from '@/theme/chartColors';
import { integerTicks, seriesKey, type ChartVariant } from '@/utils/histograms';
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
 * The `<svg>` holding the plot itself, which is simply the biggest one.
 *
 * Recharts gives every legend icon its own `svg.recharts-surface` ahead of the
 * plot, so taking the first match exports a 9px square.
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
  variant: ChartVariant;
}

/** "Teaching load" -> "teaching_load", so the saved file names itself. */
function slug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function HistogramChart({
  title,
  caption,
  axisLabel,
  rows,
  seriesNames,
  variant,
}: HistogramChartProps): JSX.Element {
  const { flavor, resolved } = useColorMode();
  const palette = FLAVORS[flavor].palette;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);

  const ink = palette.text;
  const inkMuted = palette.subtext0;
  const grid = palette.surface1;
  const surface = palette.base;

  const [savingFormat, setSavingFormat] = useState<'png' | 'svg' | null>(null);

  const handleExport = async (format: 'png' | 'svg'): Promise<void> => {
    const svg = findPlotSurface(containerRef.current);
    if (!svg) return;

    const name = `${variant === 'line' ? 'line' : 'histogram'}_${slug(title)}_${timestamp()}`;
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
    setSavingFormat(format);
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
      setSavingFormat(null);
    }
  };

  const isLine = variant === 'line';

  // Shared so switching variant changes the marks and nothing else
  const axisChrome = {
    tick: { fill: inkMuted, fontSize: 11 },
    stroke: grid,
    tickLine: false,
    label: {
      value: axisLabel,
      position: 'insideBottom' as const,
      offset: -14,
      fill: inkMuted,
      fontSize: 11,
    },
  };

  const gridLines = (
    <CartesianGrid stroke={grid} strokeDasharray="2 4" vertical={false} />
  );

  const yAxis = (
    <YAxis
      allowDecimals={false}
      tick={{ fill: inkMuted, fontSize: 11 }}
      stroke={grid}
      tickLine={false}
      width={34}
    />
  );

  const tooltip = (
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
  );

  const legend = seriesNames.length > 1 ? (
    <Legend
      verticalAlign="top"
      align="right"
      height={24}
      iconType="square"
      iconSize={9}
      wrapperStyle={{ fontSize: 11 }}
      // The swatch carries identity, so the label stays legible ink
      formatter={(value: string) => <span style={{ color: inkMuted }}>{value}</span>}
    />
  ) : undefined;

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

        <HStack gap={2} flexShrink={0}>
          <Button
            size="xs"
            variant="outline"
            colorPalette="gray"
            disabled={exporting || rows.length === 0}
            loading={savingFormat === 'png'}
            onClick={() => void handleExport('png')}
          >
            <Icon as={Download} boxSize={3} /> PNG
          </Button>
          <Button
            size="xs"
            variant="outline"
            colorPalette="gray"
            disabled={exporting || rows.length === 0}
            loading={savingFormat === 'svg'}
            onClick={() => void handleExport('svg')}
          >
            <Icon as={Download} boxSize={3} /> SVG
          </Button>
        </HStack>
      </HStack>

      <Box ref={containerRef} h="240px" mt={2}>
        {rows.length === 0 ? (
          <Box h="100%" display="flex" alignItems="center" justifyContent="center">
            <Text fontSize="xs" color="fg.muted">No professors left to chart</Text>
          </Box>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            {isLine ? (
              <LineChart data={rows} margin={{ top: 4, right: 12, bottom: 22, left: 0 }}>
                {gridLines}
                <XAxis
                  dataKey="x"
                  // Numeric, so a professor at 8.5 sits between two ticks
                  type="number"
                  domain={['dataMin', 'dataMax']}
                  ticks={integerTicks(rows as Record<string, number>[])}
                  {...axisChrome}
                />
                {yAxis}
                {tooltip}
                {legend}
                {seriesNames.map((name, idx) => (
                  <Line
                    key={name}
                    type="linear"
                    dataKey={seriesKey(idx)}
                    name={name}
                    stroke={seriesColor(resolved, idx)}
                    strokeWidth={2}
                    dot={{ r: 3, fill: seriesColor(resolved, idx), strokeWidth: 0 }}
                    activeDot={{ r: 5, stroke: surface, strokeWidth: 2 }}
                  />
                ))}
              </LineChart>
            ) : (
              <BarChart data={rows} margin={{ top: 4, right: 8, bottom: 22, left: 0 }} barGap={2}>
                {gridLines}
                <XAxis dataKey="bin" {...axisChrome} />
                {yAxis}
                {tooltip}
                {legend}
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
            )}
          </ResponsiveContainer>
        )}
      </Box>
    </Box>
  );
}
