/**
 * Salva um gráfico como imagem. Título, descrição e legenda são HTML na tela,
 * então são redesenhados dentro do SVG que o Recharts gerou.
 */

import type { RefObject } from 'react';
import { shortenSeriesName } from '@/utils/histograms';
import type { ZipEntry } from '@/utils/zip';

export type ChartFormat = 'png' | 'svg';

export const CHART_FORMATS: { value: ChartFormat; label: string }[] = [
  { value: 'png', label: 'PNG' },
  { value: 'svg', label: 'SVG' },
];

/** Os gráficos de um painel, para o "Exportar tudo" do card que os contém */
export interface ChartsExporter {
  /** Todo gráfico com dados já está desenhado */
  ready: () => boolean;
  /** Lança erro se nenhum gráfico tem dados */
  collect: (format: ChartFormat) => Promise<ZipEntry[]>;
}

const CHARTS_TIMEOUT_MS = 10_000;
const CHARTS_POLL_MS = 100;

/**
 * Os gráficos de `charts` como arquivos do pacote, assim que estiverem desenhados: o
 * módulo deles é carregado sob demanda e o Recharts mede o espaço antes de desenhar.
 */
export async function collectCharts(
  charts: RefObject<ChartsExporter | null>,
  format: ChartFormat,
): Promise<ZipEntry[]> {
  const deadline = Date.now() + CHARTS_TIMEOUT_MS;
  for (;;) {
    const exporter = charts.current;
    if (exporter?.ready()) return exporter.collect(format);
    if (Date.now() > deadline) {
      throw new Error('Os gráficos não terminaram de desenhar. Tente de novo.');
    }
    await new Promise(resolve => setTimeout(resolve, CHARTS_POLL_MS));
  }
}

const PNG_SCALE = 2;

const SVG_NS = 'http://www.w3.org/2000/svg';

const TITLE_HEIGHT = 30;
const DESCRIPTION_LINE_HEIGHT = 16;
const LEGEND_HEIGHT = 22;
const LEGEND_SWATCH = 9;
const LEGEND_SWATCH_GAP = 5;
const LEGEND_GAP = 16;
const CAPTION_MARGIN = 8;
/** Largura média de um caractere em 11 px, para quebrar legenda e descrição em linhas */
const CAPTION_CHAR_WIDTH = 6;

export interface ChartLegendEntry {
  name: string;
  /** Uma cor, ou `url(#id)` nomeando um padrão dentro do SVG do gráfico */
  color: string;
  /** Começa nova linha mesmo que a entrada caiba na atual */
  startsRow?: boolean;
}

/** O que um gráfico salvo leva além do desenho */
export interface ChartCaption {
  title: string;
  /** O que o gráfico mostra, como o texto sob o título na tela */
  description: string;
  /** Explícita: as cores de texto da página não vão junto com o SVG */
  color: string;
  mutedColor: string;
  /** Vazia para um gráfico de série única */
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

/** Uma entrada posicionada por `layoutLegend`, com o nome já encurtado */
export interface LegendSlot extends ChartLegendEntry {
  x: number;
  row: number;
}

/**
 * Dispõe as entradas da esquerda para a direita, quebrando em `width`. Texto
 * SVG não quebra linha, então um nome maior que uma linha inteira é encurtado.
 */
export function layoutLegend(entries: ChartLegendEntry[], width: number): LegendSlot[] {
  const labelStart = LEGEND_SWATCH + LEGEND_SWATCH_GAP;
  const available = width - 2 * CAPTION_MARGIN - labelStart;
  const maxChars = Math.max(1, Math.floor(available / CAPTION_CHAR_WIDTH));

  const slots: LegendSlot[] = [];
  let x = CAPTION_MARGIN;
  let row = 0;
  for (const { name, color, startsRow } of entries) {
    const fitted = shortenSeriesName(name, maxChars);
    const entryWidth = labelStart + fitted.length * CAPTION_CHAR_WIDTH;
    if (x > CAPTION_MARGIN && (startsRow || x + entryWidth > width - CAPTION_MARGIN)) {
      x = CAPTION_MARGIN;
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

/**
 * Quebra `content` entre palavras em linhas que cabem em `width`, porque texto
 * SVG não quebra linha. Uma palavra maior que a linha ocupa uma linha inteira.
 */
export function wrapText(content: string, width: number): string[] {
  const maxChars = Math.max(1, Math.floor((width - 2 * CAPTION_MARGIN) / CAPTION_CHAR_WIDTH));
  const lines: string[] = [];
  let line = '';
  for (const word of content.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

interface CaptionLayout {
  descriptionLines: string[];
  slots: LegendSlot[];
  legendTop: number;
  /** Altura da faixa acima do gráfico: título, descrição e legenda */
  band: number;
}

function layoutCaption(caption: ChartCaption, width: number): CaptionLayout {
  const descriptionLines = wrapText(caption.description, width);
  const slots = caption.legend.length > 1 ? layoutLegend(caption.legend, width) : [];
  const legendRows = slots.length ? slots[slots.length - 1].row + 1 : 0;
  const legendTop = TITLE_HEIGHT + descriptionLines.length * DESCRIPTION_LINE_HEIGHT;
  return { descriptionLines, slots, legendTop, band: legendTop + legendRows * LEGEND_HEIGHT };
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

  const { descriptionLines, slots, legendTop, band } = layoutCaption(caption, width);

  const body = document.createElementNS(SVG_NS, 'g');
  body.setAttribute('transform', `translate(0, ${band})`);
  while (clone.firstChild) body.appendChild(clone.firstChild);

  // O fundo vem da página, não do SVG; sem ele o PNG sai transparente e some num
  // visualizador escuro.
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('width', '100%');
  rect.setAttribute('height', '100%');
  rect.setAttribute('fill', background);

  clone.append(rect, text(caption.title, CAPTION_MARGIN, 20, caption.color, 14, '600'));
  descriptionLines.forEach((line, idx) => {
    const baseline = TITLE_HEIGHT + 6 + idx * DESCRIPTION_LINE_HEIGHT;
    clone.append(text(line, CAPTION_MARGIN, baseline, caption.mutedColor, 11, '400'));
  });
  if (slots.length) clone.append(buildLegend(slots, caption.mutedColor, legendTop + 14));
  clone.append(body);

  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height + band));
  clone.setAttribute('viewBox', `0 0 ${width} ${height + band}`);

  return new XMLSerializer().serializeToString(clone);
}

/** Espelha downloadText() em utils/solverResult.ts, inclusive a ordem de revogação. */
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

/** O gráfico como SVG, com título, descrição e legenda redesenhados como no PNG */
export function chartSVGBlob(
  svg: SVGSVGElement,
  background: string,
  caption: ChartCaption,
): Blob {
  const { width, height } = svg.getBoundingClientRect();
  const source = serialize(svg, background, caption, width, height);
  return new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
}

/** O gráfico rasterizado em PNG. Lança erro se o navegador não conseguir desenhá-lo. */
export async function chartPNGBlob(
  svg: SVGSVGElement,
  background: string,
  caption: ChartCaption,
): Promise<Blob> {
  const box = svg.getBoundingClientRect();
  const width = box.width;
  const height = box.height + layoutCaption(caption, width).band;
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
