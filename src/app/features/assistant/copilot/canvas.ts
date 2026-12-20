/**
 * Lo que Nuti dibuja en el chat: gráficas, cifras y tablas
 * (`doc/contrato-api/assistant/canvas.md`, el `canvas/spec.ts` de alkimia).
 *
 * Un catálogo cerrado de bloques, nunca HTML. Lo declara el backend
 * (`draw_canvas`), resuelve él los datos por referencia y aplica los topes,
 * así que aquí solo se comprueba la forma: lo que no encaja se descarta en vez
 * de pintarse a medias, porque el lienzo llega de un modelo.
 */

/** La herramienta con la que se dibuja. No se declara: la declara el backend. */
export const CANVAS_TOOL = 'draw_canvas';
/** Lo que se le dice al backend para que la ofrezca. */
export const CANVAS_CAPABILITY = 'canvas';

export const CANVAS_BLOCK_TYPES = ['kpi', 'line', 'bars', 'donut', 'table', 'note'] as const;
export type CanvasBlockType = (typeof CANVAS_BLOCK_TYPES)[number];
export type CanvasBlockSize = 'small' | 'wide' | 'full';

/** Los mismos topes que el backend (§2): si llega más, es que algo va mal, y se recorta. */
export const CANVAS_LIMITS = {
  blocks: 8,
  points: 400,
  rows: 50,
  columns: 6,
  title: 80,
  text: 280,
  unit: 24,
} as const;

export interface CanvasBlock {
  type: CanvasBlockType;
  size: CanvasBlockSize;
  title?: string;
  unit?: string;
  source?: string;
  labels: string[];
  /** `null` es un hueco, no un cero. */
  values: (number | null)[];
  values2?: (number | null)[];
  columns: string[];
  rows: string[][];
  text?: string;
  /** Los números los escribió el modelo: se pinta «Calculado por Nuti». */
  computed: boolean;
  /** La referencia no se resolvió: se pinta «sin datos». */
  unavailable: boolean;
}

export interface NutiCanvas {
  title?: string;
  blocks: CanvasBlock[];
}

const DEFAULT_SIZE: Record<CanvasBlockType, CanvasBlockSize> = {
  kpi: 'small',
  table: 'full',
  line: 'wide',
  bars: 'wide',
  donut: 'wide',
  note: 'wide',
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.replace(/\s+/g, ' ').trim();
  return clean === '' ? undefined : clean.slice(0, max);
}

function texts(value: unknown, max: number, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  return value.slice(-limit).map((item) => (typeof item === 'number' ? String(item) : (text(item, max) ?? '')));
}

/** Una serie: números o huecos; lo que no es número cuenta como hueco. Se quedan los últimos puntos. */
function numbers(value: unknown): (number | null)[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(-CANVAS_LIMITS.points)
    .map((item) => (typeof item === 'number' && Number.isFinite(item) ? item : null));
}

function block(raw: unknown): CanvasBlock | null {
  if (!isRecord(raw)) return null;
  const type = raw['type'];
  if (!CANVAS_BLOCK_TYPES.includes(type as CanvasBlockType)) return null;
  const kind = type as CanvasBlockType;
  const size = ['small', 'wide', 'full'].includes(raw['size'] as string)
    ? (raw['size'] as CanvasBlockSize)
    : DEFAULT_SIZE[kind];
  const unavailable = raw['unavailable'] === true;

  const values2 = numbers(raw['values2']);
  const result: CanvasBlock = {
    type: kind,
    size,
    title: text(raw['title'], CANVAS_LIMITS.title),
    unit: text(raw['unit'], CANVAS_LIMITS.unit),
    source: text(raw['source'], CANVAS_LIMITS.title),
    labels: texts(raw['labels'], CANVAS_LIMITS.title, CANVAS_LIMITS.points),
    values: numbers(raw['values']),
    ...(values2.length > 0 ? { values2 } : {}),
    columns: texts(raw['columns'], CANVAS_LIMITS.title, CANVAS_LIMITS.columns),
    rows: Array.isArray(raw['rows'])
      ? raw['rows'].slice(0, CANVAS_LIMITS.rows).map((row) => texts(row, CANVAS_LIMITS.text, CANVAS_LIMITS.columns))
      : [],
    text: text(raw['text'], CANVAS_LIMITS.text),
    computed: !unavailable && raw['computed'] === true,
    unavailable,
  };
  // Un bloque que dice tener datos y no trae nada que pintar es un bloque sin datos.
  if (!unavailable && isEmpty(result)) result.unavailable = true;
  return result;
}

function isEmpty(block: CanvasBlock): boolean {
  switch (block.type) {
    case 'note':
      return !block.text;
    case 'table':
      return block.rows.length === 0;
    default:
      return block.values.every((value) => value === null);
  }
}

/** El lienzo tal como se pinta, o `null` si lo que llegó no es un lienzo. */
export function normalizeCanvas(raw: unknown): NutiCanvas | null {
  if (!isRecord(raw) || !Array.isArray(raw['blocks'])) return null;
  const blocks = raw['blocks']
    .map(block)
    .filter((item): item is CanvasBlock => item !== null)
    .slice(0, CANVAS_LIMITS.blocks);
  if (blocks.length === 0) return null;
  const title = text(raw['title'], CANVAS_LIMITS.title);
  return { ...(title ? { title } : {}), blocks };
}

/** Si una etiqueta es una fecha ISO (`2026-10-01` o con hora): se escribe como fecha. */
export function isoDate(label: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}(?:T[\d:.]+(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(label)) return null;
  const date = new Date(label.length === 10 ? `${label}T00:00:00` : label);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Un mes `YYYY-MM` (los ingresos por mes). */
export function isoMonth(label: string): Date | null {
  return /^\d{4}-\d{2}$/.test(label) ? new Date(`${label}-01T00:00:00`) : null;
}

/** Las etiquetas como se leen: fechas y meses en el idioma de la persona, lo demás tal cual. */
export function displayLabels(labels: readonly string[], locale: string): string[] {
  const days = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
  const daysWithYear = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: '2-digit' });
  const months = new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' });
  const dates = labels.map(isoDate);
  if (labels.length > 0 && dates.every((date) => date !== null)) {
    // Con el año solo si la serie cruza de año: si no, sobra.
    const years = new Set(dates.map((date) => date!.getFullYear()));
    return dates.map((date) => (years.size > 1 ? daysWithYear : days).format(date!));
  }
  return labels.map((label) => {
    const month = isoMonth(label);
    return month ? months.format(month) : label;
  });
}

/** Un número como se lee: con los decimales que tenga (hasta 2) y separadores del idioma. */
export function formatNumber(value: number | null, locale: string): string {
  if (value === null) return '—';
  return new Intl.NumberFormat(locale, { maximumFractionDigits: Math.abs(value) >= 100 ? 0 : 2 }).format(value);
}

/** El resumen de una línea que lee un lector de pantalla en vez de la gráfica. */
export function describeSeries(block: CanvasBlock, locale: string): string {
  const shown = displayLabels(block.labels, locale);
  const points = block.values
    .map((value, index) => (value === null ? null : `${shown[index] ?? index + 1}: ${formatNumber(value, locale)}${block.unit ? ` ${block.unit}` : ''}`))
    .filter((item): item is string => item !== null);
  return [block.title, ...points].filter(Boolean).join('; ');
}
