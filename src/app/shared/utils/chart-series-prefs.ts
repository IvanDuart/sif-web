/**
 * Preferencia de qué series de la gráfica de mediciones están encendidas
 * (peso, IMC, grasa…), por tipo de gráfica. Vive en `localStorage` para que
 * sobreviva a la recarga; la comparten la ficha del paciente y «Mi evolución».
 */
export type MeasurementChartKind = 'composition' | 'anthropometry';

export const CHART_SERIES_PREFS_KEY = 'measurement-chart-series';

type Prefs = Partial<Record<MeasurementChartKind, string[]>>;

function read(): Prefs {
  try {
    const raw = globalThis.localStorage?.getItem(CHART_SERIES_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === 'object' ? (parsed as Prefs) : {};
  } catch {
    return {};
  }
}

/** Campos visibles guardados para ese tipo, o `null` si nunca se eligieron. */
export function loadVisibleSeries(kind: MeasurementChartKind): string[] | null {
  const fields = read()[kind];
  return Array.isArray(fields) ? fields.filter((f) => typeof f === 'string') : null;
}

/**
 * Guarda la visibilidad de las series pintadas. Las que no se pintaron (el
 * paciente no tiene datos de ellas) conservan lo que hubiera guardado antes.
 */
export function saveVisibleSeries(
  kind: MeasurementChartKind,
  rendered: readonly string[],
  visible: readonly string[],
  fallback: readonly string[],
): void {
  const previous = loadVisibleSeries(kind) ?? [...fallback];
  const next = [...previous.filter((f) => !rendered.includes(f)), ...visible];
  try {
    globalThis.localStorage?.setItem(CHART_SERIES_PREFS_KEY, JSON.stringify({ ...read(), [kind]: next }));
  } catch {
    // Sin almacenamiento (modo privado, cuota): la elección dura lo que la página.
  }
}

/** ¿Empieza encendida la serie? Lo guardado manda; si no, sólo la principal. */
export function isSeriesVisible(kind: MeasurementChartKind, field: string, primaryField: string): boolean {
  const stored = loadVisibleSeries(kind);
  return stored ? stored.includes(field) : field === primaryField;
}
