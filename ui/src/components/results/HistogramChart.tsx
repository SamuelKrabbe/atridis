import { useId, useImperativeHandle, useRef, useState, type JSX, type Ref } from 'react';
import { Box, HStack, VStack, Text, Button, Icon } from '@chakra-ui/react';
import { Download } from 'lucide-react';
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { useColorMode } from '@/hooks/useColorMode';
import { PALETTES } from '@/theme/palette';
import { seriesColor } from '@/theme/chartColors';
import { markedKey, seriesKey } from '@/utils/histograms';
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
  addsPreAndPds,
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
  addsPreAndPds: boolean;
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
              {addsPreAndPds && total > 0 && (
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
  /** Splits each bar into a solid part, with neither a PRE nor a PDS term, and a hatched rest. */
  addsPreAndPds: boolean;
  exportRef?: Ref<ChartExporter>;
}

/** One diagonal fill per color, kept inside the plot's SVG so a saved chart carries it. */
function HatchPattern({ id, color }: { id: string; color: string }): JSX.Element {
  return (
    <pattern id={id} width={6} height={6} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width={6} height={6} fill={color} fillOpacity={0.18} />
      <rect width={2} height={6} fill={color} />
    </pattern>
  );
}

const SOLID_LABEL = 'Sem PRE nem PDS';
const HATCHED_LABEL = 'Com PRE ou PDS';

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
  addsPreAndPds,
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

  const colors = seriesNames.map((_, idx) => seriesColor(resolved, idx));

  // Pattern ids are global to the page, and a chart in a hidden tab cannot lend
  // its pattern to a visible one.
  const hatchPrefix = `hatch-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const hatchId = (idx: number): string => `${hatchPrefix}-${idx}`;
  const keyHatchId = `${hatchPrefix}-key`;

  // On screen the panel holds one legend for all four charts, but a saved chart
  // leaves the panel behind.
  const exportLegend: ChartLegendEntry[] = [
    ...(seriesNames.length > 1
      ? seriesNames.map((name, idx) => ({ name, color: colors[idx] }))
      : []),
    ...(addsPreAndPds
      ? [
        { name: SOLID_LABEL, color: inkMuted, startsRow: true },
        { name: HATCHED_LABEL, color: `url(#${keyHatchId})` },
      ]
      : []),
  ];

  const render = async (format: ChartFormat): Promise<{ filename: string; blob: Blob }> => {
    const svg = findPlotSurface(containerRef.current);
    if (!svg) throw new Error(`O gráfico "${title}" não tem nada desenhado para exportar.`);

    const exportCaption = {
      title: `${title} — ${axisLabel}`,
      color: ink,
      mutedColor: inkMuted,
      legend: exportLegend,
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
          addsPreAndPds={addsPreAndPds}
          surface={surface}
          border={grid}
          ink={ink}
          inkMuted={inkMuted}
        />
      }
    />
  );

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
          {addsPreAndPds && (
            <HStack gap={3} mt={1} flexWrap="wrap">
              <HStack gap={1.5}>
                <Box boxSize="10px" borderRadius="2px" bg={inkMuted} flexShrink={0} />
                <Text fontSize="xs">{SOLID_LABEL}</Text>
              </HStack>
              <HStack gap={1.5}>
                <Box
                  boxSize="10px"
                  borderRadius="2px"
                  flexShrink={0}
                  backgroundImage={`repeating-linear-gradient(45deg, ${inkMuted} 0 2px, transparent 2px 4px)`}
                />
                <Text fontSize="xs">{HATCHED_LABEL}</Text>
              </HStack>
            </HStack>
          )}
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
              {addsPreAndPds && (
                <defs>
                  <HatchPattern id={keyHatchId} color={inkMuted} />
                  {colors.map((color, idx) => (
                    <HatchPattern key={idx} id={hatchId(idx)} color={color} />
                  ))}
                </defs>
              )}
              {/* A stacked bar rounds only its top part, which may be empty. */}
              {seriesNames.flatMap((name, idx) => [
                <Bar
                  key={seriesKey(idx)}
                  dataKey={seriesKey(idx)}
                  name={name}
                  stackId={seriesKey(idx)}
                  fill={colors[idx]}
                  // Matches the hatched part's outline, or the two differ in width.
                  stroke={addsPreAndPds ? colors[idx] : undefined}
                  radius={addsPreAndPds ? 0 : [4, 4, 0, 0]}
                  maxBarSize={continuous ? undefined : 38}
                />,
                ...(addsPreAndPds ? [
                  <Bar
                    key={markedKey(idx)}
                    dataKey={markedKey(idx)}
                    name={`${name} (${HATCHED_LABEL.toLowerCase()})`}
                    stackId={seriesKey(idx)}
                    fill={`url(#${hatchId(idx)})`}
                    stroke={colors[idx]}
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
