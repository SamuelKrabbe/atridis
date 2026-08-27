/**
 * Saves a rendered chart as a standalone image.
 *
 * The charts are the part of a run that ends up in a report or a slide, so they
 * have to leave the page as a file. Recharts already draws real SVG, so the
 * export serializes the plot rather than redrawing it. The title and the legend
 * are the exception: on screen they are HTML around the chart, so they have to
 * be drawn into the SVG or the saved file would arrive without them — and a
 * four-solution chart with no legend says nothing.
 */

/** Canvas scale for PNG export, so the file survives being printed. */
const PNG_SCALE = 2;

const SVG_NS = 'http://www.w3.org/2000/svg';

const TITLE_HEIGHT = 30;
const LEGEND_HEIGHT = 22;
const LEGEND_SWATCH = 9;
const LEGEND_GAP = 16;
/** Rough width per character at the legend's font size, for laying entries out. */
const LEGEND_CHAR_WIDTH = 6;

export interface ChartLegendEntry {
  name: string;
  color: string;
}

export interface ChartCaption {
  title: string;
  /** Ink for the title. The page's own text color does not travel with the SVG. */
  color: string;
  /** Ink for the legend labels. */
  mutedColor: string;
  /** Empty for a single-series chart, which needs no legend. */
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

/** Swatch-and-label pairs laid out left to right, mirroring the on-screen legend. */
function buildLegend(entries: ChartLegendEntry[], mutedColor: string, y: number): SVGGElement {
  const group = document.createElementNS(SVG_NS, 'g');
  let x = 8;

  for (const entry of entries) {
    const swatch = document.createElementNS(SVG_NS, 'rect');
    swatch.setAttribute('x', String(x));
    swatch.setAttribute('y', String(y - LEGEND_SWATCH));
    swatch.setAttribute('width', String(LEGEND_SWATCH));
    swatch.setAttribute('height', String(LEGEND_SWATCH));
    swatch.setAttribute('rx', '2');
    swatch.setAttribute('fill', entry.color);
    group.appendChild(swatch);

    x += LEGEND_SWATCH + 5;
    group.appendChild(text(entry.name, x, y, mutedColor, 11, '400'));
    x += entry.name.length * LEGEND_CHAR_WIDTH + LEGEND_GAP;
  }
  return group;
}

function bandHeight(caption: ChartCaption): number {
  return TITLE_HEIGHT + (caption.legend.length > 1 ? LEGEND_HEIGHT : 0);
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

  const band = bandHeight(caption);

  // The card around the chart supplies the title on screen; the file leaves
  // without it, so the plot slides down and the caption takes the space
  const body = document.createElementNS(SVG_NS, 'g');
  body.setAttribute('transform', `translate(0, ${band})`);
  while (clone.firstChild) body.appendChild(clone.firstChild);

  // A transparent PNG disappears against a dark viewer, and the on-screen
  // surface comes from the page rather than the SVG, so paint it in
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('width', '100%');
  rect.setAttribute('height', '100%');
  rect.setAttribute('fill', background);

  clone.append(rect, text(caption.title, 8, 20, caption.color, 14, '600'));
  if (caption.legend.length > 1) {
    clone.append(buildLegend(caption.legend, caption.mutedColor, TITLE_HEIGHT + 14));
  }
  clone.append(body);

  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height + band));
  clone.setAttribute('viewBox', `0 0 ${width} ${height + band}`);

  return new XMLSerializer().serializeToString(clone);
}

/** Matches downloadText() in utils/solverResult.ts, including the revoke order. */
function triggerDownload(url: string, filename: string): void {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadChartSVG(
  svg: SVGSVGElement,
  filename: string,
  background: string,
  caption: ChartCaption,
): void {
  const { width, height } = svg.getBoundingClientRect();
  const source = serialize(svg, background, caption, width, height);
  const blob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  triggerDownload(URL.createObjectURL(blob), `${filename}.svg`);
}

/**
 * Rasterizes the chart and saves it.
 *
 * @throws Error The browser could not decode the serialized SVG, or refused a
 *     2D context. Both are reported rather than swallowed: a download that
 *     silently produces nothing looks like a broken button.
 */
export async function downloadChartPNG(
  svg: SVGSVGElement,
  filename: string,
  background: string,
  caption: ChartCaption,
): Promise<void> {
  const box = svg.getBoundingClientRect();
  const width = box.width;
  const height = box.height + bandHeight(caption);
  const source = serialize(svg, background, caption, box.width, box.height);
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('The browser could not read the chart image.'));
    image.src = url;
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * PNG_SCALE));
  canvas.height = Math.max(1, Math.round(height * PNG_SCALE));

  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser did not provide a canvas to draw on.');

  context.scale(PNG_SCALE, PNG_SCALE);
  context.drawImage(image, 0, 0, width, height);

  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('The browser produced no image data.');

  triggerDownload(URL.createObjectURL(blob), `${filename}.png`);
}
