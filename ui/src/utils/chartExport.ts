/**
 * Saves a rendered chart as a standalone image.
 *
 * Serializes the plot Recharts already drew. The title and legend are redrawn
 * into it because on screen they are HTML around the chart, and a saved
 * four-solution chart with no legend says nothing.
 */

import { shortenSeriesName } from '@/utils/histograms';

/** So the PNG survives being printed */
const PNG_SCALE = 2;

const SVG_NS = 'http://www.w3.org/2000/svg';

const TITLE_HEIGHT = 30;
const LEGEND_HEIGHT = 22;
const LEGEND_SWATCH = 9;
const LEGEND_SWATCH_GAP = 5;
const LEGEND_GAP = 16;
const LEGEND_MARGIN = 8;
/** Rough per-character width at the legend's font size, for laying entries out */
const LEGEND_CHAR_WIDTH = 6;

export interface ChartLegendEntry {
  name: string;
  color: string;
  /** Opens a new row, keeping an entry of another kind away from the solutions */
  startsRow?: boolean;
}

export interface ChartCaption {
  title: string;
  /** The page's own text colors do not travel with the SVG. */
  color: string;
  mutedColor: string;
  /** Empty for a chart with nothing to tell apart, such as a plain single-series one */
  legend: ChartLegendEntry[];
}

function text(
  content: string,
  x: number,
  y: number,
  fill: string,
  size: number,
  weight: string,
): SVGTextElement {
  const node = document.createElementNS(SVG_NS, 'text');
  node.setAttribute('x', String(x));
  node.setAttribute('y', String(y));
  node.setAttribute('fill', fill);
  node.setAttribute('font-size', String(size));
  node.setAttribute('font-weight', weight);
  node.setAttribute('font-family', 'sans-serif');
  node.textContent = content;
  return node;
}

export interface LegendSlot extends ChartLegendEntry {
  x: number;
  row: number;
}

/**
 * Places the entries left to right, wrapping at `width`.
 *
 * SVG text does not wrap and would run off the image, so a name too long for a
 * row of its own is shortened.
 */
export function layoutLegend(entries: ChartLegendEntry[], width: number): LegendSlot[] {
  const labelStart = LEGEND_SWATCH + LEGEND_SWATCH_GAP;
  const available = width - 2 * LEGEND_MARGIN - labelStart;
  const maxChars = Math.max(1, Math.floor(available / LEGEND_CHAR_WIDTH));

  const slots: LegendSlot[] = [];
  let x = LEGEND_MARGIN;
  let row = 0;
  for (const { name, color, startsRow } of entries) {
    const fitted = shortenSeriesName(name, maxChars);
    const entryWidth = labelStart + fitted.length * LEGEND_CHAR_WIDTH;
    if (x > LEGEND_MARGIN && (startsRow || x + entryWidth > width - LEGEND_MARGIN)) {
      x = LEGEND_MARGIN;
      row += 1;
    }
    slots.push({ name: fitted, color, x, row });
    x += entryWidth + LEGEND_GAP;
  }
  return slots;
}

function buildLegend(slots: LegendSlot[], mutedColor: string, firstBaseline: number): SVGGElement {
  const group = document.createElementNS(SVG_NS, 'g');

  for (const { name, color, x, row } of slots) {
    const y = firstBaseline + row * LEGEND_HEIGHT;
    const swatch = document.createElementNS(SVG_NS, 'rect');
    swatch.setAttribute('x', String(x));
    swatch.setAttribute('y', String(y - LEGEND_SWATCH));
    swatch.setAttribute('width', String(LEGEND_SWATCH));
    swatch.setAttribute('height', String(LEGEND_SWATCH));
    swatch.setAttribute('rx', '2');
    swatch.setAttribute('fill', color);
    group.appendChild(swatch);
    group.appendChild(text(name, x + LEGEND_SWATCH + LEGEND_SWATCH_GAP, y, mutedColor, 11, '400'));
  }
  return group;
}

function legendSlots(caption: ChartCaption, width: number): LegendSlot[] {
  return caption.legend.length > 1 ? layoutLegend(caption.legend, width) : [];
}

function bandHeight(slots: LegendSlot[]): number {
  const rows = slots.length ? slots[slots.length - 1].row + 1 : 0;
  return TITLE_HEIGHT + rows * LEGEND_HEIGHT;
}

function serialize(
  svg: SVGSVGElement,
  background: string,
  caption: ChartCaption,
  width: number,
  height: number,
): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', SVG_NS);

  const slots = legendSlots(caption, width);
  const band = bandHeight(slots);

  // The card supplies the title on screen, so the plot slides down to make room.
  const body = document.createElementNS(SVG_NS, 'g');
  body.setAttribute('transform', `translate(0, ${band})`);
  while (clone.firstChild) body.appendChild(clone.firstChild);

  // The surface comes from the page, not the SVG; without it the PNG is
  // transparent and vanishes against a dark viewer.
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('width', '100%');
  rect.setAttribute('height', '100%');
  rect.setAttribute('fill', background);

  clone.append(rect, text(caption.title, 8, 20, caption.color, 14, '600'));
  if (slots.length) clone.append(buildLegend(slots, caption.mutedColor, TITLE_HEIGHT + 14));
  clone.append(body);

  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height + band));
  clone.setAttribute('viewBox', `0 0 ${width} ${height + band}`);

  return new XMLSerializer().serializeToString(clone);
}

/** Matches downloadText() in utils/solverResult.ts, including the revoke order. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/** The chart as SVG, with the title and legend redrawn into it as for the PNG. */
export function chartSVGBlob(
  svg: SVGSVGElement,
  background: string,
  caption: ChartCaption,
): Blob {
  const { width, height } = svg.getBoundingClientRect();
  const source = serialize(svg, background, caption, width, height);
  return new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
}

/**
 * The chart rasterized to PNG.
 *
 * Throws rather than swallowing: a download that silently produces nothing
 * looks like a broken button.
 */
export async function chartPNGBlob(
  svg: SVGSVGElement,
  background: string,
  caption: ChartCaption,
): Promise<Blob> {
  const box = svg.getBoundingClientRect();
  const width = box.width;
  const height = box.height + bandHeight(legendSlots(caption, width));
  const source = serialize(svg, background, caption, box.width, box.height);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('O navegador não conseguiu ler a imagem do gráfico.'));
    image.src = url;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * PNG_SCALE));
  canvas.height = Math.max(1, Math.round(height * PNG_SCALE));

  const context = canvas.getContext('2d');
  if (!context) throw new Error('O navegador não forneceu uma área de desenho.');

  context.scale(PNG_SCALE, PNG_SCALE);
  context.drawImage(image, 0, 0, width, height);

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('O navegador não produziu dados de imagem.');
  return blob;
}
