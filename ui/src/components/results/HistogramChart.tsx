import { useImperativeHandle, useRef, useState, type JSX, type Ref } from 'react';
import { Box, HStack, VStack, Text, Button, Icon } from '@chakra-ui/react';
import { Download } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useColorMode } from '@/hooks/useColorMode';
import { PALETTES } from '@/theme/palette';
import { markedColor, seriesColor } from '@/theme/chartColors';
import { markedKey, seriesKey, shortenSeriesName } from '@/utils/histograms';
import {
  chartPNGBlob, chartSVGBlob, downloadBlob, type ChartLegendEntry,
} from '@/utils/chartExport';
import { toaster } from '@/components/ui/toaster-instance';
import { timestamp } from '@/utils/solverResult';

interface TooltipPayloadEntry {
  /** The whole row: the bin's spelled-out interval and every series' counts */
  payload?: Record<string, string | number>;
}

function professors(count: number): string {
  return `${count} professor${count === 1 ? '' : 'es'}`;
}

/**
 * Read from the row rather than from the payload entries, which come one per
 * bar: a stacked series would otherwise list its two halves as two series.
 */
function ChartTooltip({
  active,
  payload,
  axisLabel,
  continuous,
  seriesNames,
  colors,
  stacked,
  surface,
  border,
  ink,
  inkMuted,
}: {
  active?: boolean;
  payload?: TooltipPayloadEntry[];
  axisLabel: string;
  continuous: boolean;
  seriesNames: string[];
  colors: string[];
  stacked: boolean;
  surface: string;
  border: string;
  ink: string;
  inkMuted: string;
}): JSX.Element | null {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;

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
        {axisLabel} {continuous ? '' : '= '}{row.range}
      </Text>
      {seriesNames.map((name, idx) => {
        const marked = Number(row[markedKey(idx)] ?? 0);
        const total = Number(row[seriesKey(idx)] ?? 0) + marked;
        return (
          <HStack key={seriesKey(idx)} gap={2} align="center">
            <Box w="8px" h="8px" borderRadius="2px" bg={colors[idx]} flexShrink={0} />
            <Text fontSize="xs" color={ink}>
              {seriesNames.length > 1 ? `${name}: ` : ''}
              <strong>{professors(total)}</strong>
              {stacked && total > 0 && (
                <Text as="span" color={inkMuted}> ({marked} com PRE ou PDS)</Text>
              )}
            </Text>
          </HStack>
        );
      })}
    </Box>
  );
}

/**
 * The `<svg>` holding the plot itself, which is simply the biggest one
 *
 * Recharts can emit a `svg.recharts-surface` per decoration ahead of the plot,
 * so taking the first match risks exporting a few pixels of one.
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

interface EdgeTickProps {
  x?: number;
  y?: number;
  payload?: { value?: string | number };
  index?: number;
  /** Ticks on the axis, which is also the number of bins */
  visibleTicksCount?: number;
  /** Axis width in pixels, the only route to a band's width */
  width?: number;
  fill: string;
  lastEdge: string | null;
}

/**
 * Tick labels at the bin edges rather than under the bars
 *
 * A bar covers the values between two whole numbers, so a label centered under
 * it claims a precision the bin does not have. Recharts hands each tick its
 * band's center, so every label shifts half a band left, and the last bin draws
 * its right edge as well.
 */
function EdgeTick({
  x = 0,
  y = 0,
  payload,
  index = 0,
  visibleTicksCount = 1,
  width = 0,
  fill,
  lastEdge,
}: EdgeTickProps): JSX.Element {
  const halfBand = width / visibleTicksCount / 2;
  const isLast = index === visibleTicksCount - 1;
  return (
    <g>
      <text x={x - halfBand} y={y} dy={10} textAnchor="middle" fill={fill} fontSize={11}>
        {payload?.value}
      </text>
      {isLast && lastEdge !== null && (
        <text x={x + halfBand} y={y} dy={10} textAnchor="middle" fill={fill} fontSize={11}>
          {lastEdge}
        </text>
      )}
    </g>
  );
}

export type ChartFormat = 'png' | 'svg';

/** Lets the panel collect every chart into one download */
export interface ChartExporter {
  /** Throws when the chart has nothing drawn or the browser cannot render it. */
  render: (format: ChartFormat) => Promise<{ filename: string; blob: Blob }>;
}

interface HistogramChartProps {
  title: string;
  caption: string;
  axisLabel: string;
  rows: Record<string, string | number>[];
  /** One bar group member per name, in the order the colors are assigned */
  seriesNames: string[];
  /** Right edge of the last bin, or null when there is none to draw */
  lastEdge: string | null;
  /** Ticks the axis at the bin edges and lets the bars fill their bin. */
  continuous: boolean;
  /** Splits each bar into the professors with neither a PRE nor a PDS term and the rest. */
  stacked: boolean;
  exportRef?: Ref<ChartExporter>;
}

/** "Carga horária" -> "carga_horaria", so the saved file names itself. */
function slug(title: string): string {
  return title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

export function HistogramChart({
  title,
  caption,
  axisLabel,
  rows,
  seriesNames,
  lastEdge,
  continuous,
  stacked,
  exportRef,
}: HistogramChartProps): JSX.Element {
  const { resolved } = useColorMode();
  const palette = PALETTES[resolved];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);

  const ink = palette.fg;
  const inkMuted = palette.fgMuted;
  const grid = palette.borderEmphasized;
  const surface = palette.bg;

  const [savingFormat, setSavingFormat] = useState<ChartFormat | null>(null);

  // The legend is one unwrapped row above the plot, so past two entries the
  // names have to give way or they run over the y axis. The faded-tone entry
  // takes a slot too.
  const legendChars = seriesNames.length + (stacked ? 1 : 0) > 2 ? 18 : 32;

  const colors = seriesNames.map((_, idx) => seriesColor(resolved, idx));
  const markedColors = seriesNames.map((_, idx) =>
    markedColor(resolved, idx, seriesNames.length, surface)
  );

  // A lone series names its two halves; several name themselves, and the
  // faded tone is explained once rather than per series.
  const legendEntries: ChartLegendEntry[] = seriesNames.length === 1
    ? (stacked
      ? [
        { name: 'Sem PRE nem PDS', color: colors[0] },
        { name: 'Com PRE ou PDS', color: markedColors[0] },
      ]
      : [])
    : [
      ...seriesNames.map((seriesName, idx) => ({
        name: shortenSeriesName(seriesName, legendChars),
        color: colors[idx],
      })),
      ...(stacked ? [{ name: 'tom suave: com PRE ou PDS', color: markedColors[0] }] : []),
    ];

  const render = async (format: ChartFormat): Promise<{ filename: string; blob: Blob }> => {
    const svg = findPlotSurface(containerRef.current);
    if (!svg) throw new Error(`O gráfico "${title}" não tem nada desenhado para exportar.`);

    const exportCaption = {
      title: `${title} — ${axisLabel}`,
      color: ink,
      mutedColor: inkMuted,
      legend: legendEntries,
    };
    const blob = format === 'svg'
      ? chartSVGBlob(svg, surface, exportCaption)
      : await chartPNGBlob(svg, surface, exportCaption);
    return { filename: `histogram_${slug(title)}.${format}`, blob };
  };

  useImperativeHandle(exportRef, () => ({ render }));

  const handleExport = async (format: ChartFormat): Promise<void> => {
    if (!findPlotSurface(containerRef.current)) return;

    setExporting(true);
    setSavingFormat(format);
    try {
      const { blob } = await render(format);
      downloadBlob(blob, `histogram_${slug(title)}_${timestamp()}.${format}`);
    } catch (e: unknown) {
      toaster.create({
        title: `Não foi possível salvar o ${format.toUpperCase()}`,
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

  const axisChrome = {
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
          continuous={continuous}
          seriesNames={seriesNames}
          colors={colors}
          stacked={stacked}
          surface={surface}
          border={grid}
          ink={ink}
          inkMuted={inkMuted}
        />
      }
    />
  );

  const legend = legendEntries.length > 1 ? (
    <Legend
      verticalAlign="top"
      align="right"
      height={24}
      iconType="square"
      iconSize={9}
      // Recharts lists its own entries in the reverse of the bar order.
      content={() => (
        <HStack gap={3} justify="flex-end" pr={1} wrap="nowrap" overflow="hidden">
          {legendEntries.map((entry, idx) => (
            <HStack key={idx} gap={1.5} flexShrink={0}>
              <Box boxSize="9px" bg={entry.color} flexShrink={0} />
              <Text
                fontSize="11px"
                color={inkMuted}
                whiteSpace="nowrap"
                title={seriesNames.length > 1 ? seriesNames[idx] ?? entry.name : entry.name}
              >
                {entry.name}
              </Text>
            </HStack>
          ))}
        </HStack>
      )}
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
            <Text fontSize="xs" color="fg.muted">Nenhum professor a exibir no gráfico</Text>
          </Box>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={rows}
              margin={{ top: 8, right: 8, bottom: 22, left: 0 }}
              barGap={2}
              // An interval's bar fills its bin, so the ticks between them read
              // as edges; a count's bar stays a column under its own tick.
              barCategoryGap={continuous ? 2 : '10%'}
            >
              {gridLines}
              <XAxis
                dataKey="bin"
                tick={
                  continuous
                    ? <EdgeTick fill={inkMuted} lastEdge={lastEdge} />
                    : { fill: inkMuted, fontSize: 11 }
                }
                {...axisChrome}
              />
              {yAxis}
              {tooltip}
              {legend}
              {/* A stacked bar rounds only its top half, which may be empty. */}
              {seriesNames.flatMap((name, idx) => [
                <Bar
                  key={seriesKey(idx)}
                  dataKey={seriesKey(idx)}
                  name={name}
                  stackId={seriesKey(idx)}
                  fill={colors[idx]}
                  radius={stacked ? 0 : [4, 4, 0, 0]}
                  maxBarSize={continuous ? undefined : 38}
                />,
                ...(stacked ? [
                  <Bar
                    key={markedKey(idx)}
                    dataKey={markedKey(idx)}
                    name={`${name} (com PRE ou PDS)`}
                    stackId={seriesKey(idx)}
                    fill={markedColors[idx]}
                    radius={[4, 4, 0, 0]}
                    maxBarSize={continuous ? undefined : 38}
                  />,
                ] : []),
              ])}
            </BarChart>
          </ResponsiveContainer>
        )}
      </Box>
    </Box>
  );
}
