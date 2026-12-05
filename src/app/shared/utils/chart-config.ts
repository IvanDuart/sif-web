import type { ChartConfiguration, ChartOptions } from 'chart.js/auto';
import { Chart } from 'chart.js';

export interface ChartMetricSeries {
  label: string;
  field: 'weightKg' | 'bmi' | 'bodyFatPct' | 'muscleMassPct' | 'waistCm' | 'chestCm' | 'hipsCm' | 'contourCm' | 'armCm' | 'bodyWaterPct';
  color: string;
  yAxisID?: string;
}

export const METRIC_SERIES: ChartMetricSeries[] = [
  { label: 'measurements.series.weight', field: 'weightKg', color: '#059669' },
  { label: 'measurements.series.bmi', field: 'bmi', color: '#8B5CF6' },
  { label: 'measurements.series.body_fat', field: 'bodyFatPct', color: '#EF4444' },
  { label: 'measurements.series.muscle', field: 'muscleMassPct', color: '#10B981' },
  { label: 'measurements.series.waist', field: 'waistCm', color: '#F59E0B' },
  { label: 'measurements.series.chest', field: 'chestCm', color: '#06B6D4' },
  { label: 'measurements.series.hips', field: 'hipsCm', color: '#EC4899' },
  { label: 'measurements.series.contour', field: 'contourCm', color: '#6366F1' },
  { label: 'measurements.series.arm', field: 'armCm', color: '#F97316' },
  { label: 'measurements.series.body_water', field: 'bodyWaterPct', color: '#0EA5E9' },
];

// Weight is the primary series — it follows the tenant accent (lazily, so it
// stays fresh after a branding change) while the rest keep a fixed categorical
// rainbow for multi-series distinguishability.
Object.defineProperty(METRIC_SERIES[0], 'color', { get: () => themePrimary() });

/** Resolves the current brand accent as a concrete hex (from --brand-primary). */
export function themePrimary(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--brand-primary').trim();
  return /^#([0-9a-fA-F]{6})$/.test(v) ? v.toLowerCase() : '#059669';
}

/** Converts #rrggbb to rgba() with the given alpha (for canvas fills). */
export function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Creates a canvas gradient fill mimicking Taiga UI's tui-line-chart style:
 * Linear gradient from top (50% opacity) to bottom (0% opacity) using the given color.
 */
function createGradientFill(color: string, context: { chart: Chart }): CanvasGradient | string {
  const { chart } = context;
  const { ctx, chartArea } = chart;
  
  if (!ctx || !chartArea) return color;
  
  const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
  gradient.addColorStop(0, `${color}80`); // 50% opacity at top
  gradient.addColorStop(1, `${color}00`); // 0% opacity at bottom
  
  return gradient;
}

export interface ChartDatasetInput {
  label: string;
  data: (number | null)[];
  borderColor: string;
  backgroundColor: string;
  yAxisID?: 'y' | 'y1';
  fill?: boolean;
  /** Unit suffix appended in the tooltip, e.g. ' kg', ' %', ' cm'. */
  unit?: string;
  /** Dashed stroke, e.g. `[5, 4]` for a reference line. */
  borderDash?: number[];
  /** Override the point radius (0 hides the points). */
  pointRadius?: number;
  /** Skip the gradient fill and paint `backgroundColor` as a solid. */
  flat?: boolean;
  /** Estilo por punto (p. ej. `rectRot` para las tomas del paciente). */
  pointStyles?: string[];
  /** Color de relleno por punto (por defecto, el de la serie). */
  pointBackgroundColors?: string[];
  /** Color del borde por punto (por defecto, el del fondo elevado). */
  pointBorderColors?: string[];
  /** Empieza oculta: se enciende desde la leyenda. */
  hidden?: boolean;
}

export interface ChartBuildOptions {
  /**
   * Instante de cada punto (ms). Con esto el eje X es temporal: la distancia
   * entre puntos es el tiempo que pasó, y no hay etiquetas repetidas cuando
   * hay varias tomas el mismo día. Sustituye a `labels`.
   */
  timestamps?: number[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Paso de las marcas del eje temporal: unas seis marcas, nunca menos de un
 * día entre ellas (dos marcas el mismo día repetirían la fecha).
 */
export function timeTickStep(timestamps: readonly number[], target = 6): number {
  if (timestamps.length < 2) return DAY_MS;
  const range = Math.max(...timestamps) - Math.min(...timestamps);
  return Math.max(DAY_MS, Math.ceil(range / target / DAY_MS) * DAY_MS);
}

/** Fecha corta de una marca del eje: «25 nov», y con año si no es el actual. */
export function timeTickLabel(value: number, now = new Date()): string {
  const date = new Date(value);
  return date.toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    ...(date.getFullYear() !== now.getFullYear() ? { year: '2-digit' as const } : {}),
  });
}

export interface ChartAxisTitles {
  y?: string;
  y1?: string;
}

function axisTitleConfig(text: string, color: string) {
  return {
    display: true,
    text,
    color,
    font: { family: "'system-ui', '-apple-system', 'Segoe UI', Roboto, sans-serif", size: 11, weight: 600 as const },
    padding: { top: 0, bottom: 4 },
  };
}

export function buildChartConfig(
  labels: string[],
  datasets: ChartDatasetInput[],
  axisTitles?: ChartAxisTitles,
  build: ChartBuildOptions = {},
): ChartConfiguration<'line'> {
  const timestamps = build.timestamps;
  // Get CSS variables from root (Taiga UI theme colors)
  const cssVariables = getComputedStyle(document.documentElement);
  const textSecondary = cssVariables.getPropertyValue('--tui-text-secondary').trim() || '#64748b';
  const borderColor = cssVariables.getPropertyValue('--tui-border').trim() || '#e2e8f0';
  const bgElevation3 = cssVariables.getPropertyValue('--tui-background-elevation-3').trim() || '#ffffff';

  const chartOptions: ChartOptions<'line'> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      intersect: false,
      mode: 'index',
    },
    plugins: {
      legend: {
        position: 'bottom',
        labels: {
          usePointStyle: true,
          padding: 20,
          color: textSecondary,
          font: { family: "'system-ui', '-apple-system', 'Segoe UI', Roboto, sans-serif", size: 12 },
        },
      },
      tooltip: {
        backgroundColor: bgElevation3,
        titleColor: textSecondary,
        bodyColor: textSecondary,
        borderColor: borderColor,
        borderWidth: 1,
        padding: 8,
        displayColors: true,
        boxPadding: 8,
        titleFont: { weight: 'bold' as const, size: 12 },
        bodyFont: { size: 12 },
        callbacks: {
          ...(timestamps
            ? {
                title: (items: { parsed: { x: number | null } }[]) => {
                  const x = items[0]?.parsed.x;
                  return x == null
                    ? ''
                    : new Date(x).toLocaleDateString('es-AR', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      });
                },
              }
            : {}),
          label: (item) => {
            const unit = (item.dataset as { unit?: string }).unit ?? '';
            return ` ${item.dataset.label}: ${item.formattedValue}${unit}`;
          },
        },
      },
    },
    scales: {
      x: {
        ...(timestamps
          ? {
              type: 'linear' as const,
              min: Math.min(...timestamps),
              max: Math.max(...timestamps),
            }
          : {}),
        grid: { display: false },
        ticks: {
          ...(timestamps
            ? { stepSize: timeTickStep(timestamps), callback: (value: string | number) => timeTickLabel(Number(value)) }
            : {}),
          maxRotation: 45,
          color: textSecondary,
          font: { family: "'system-ui', '-apple-system', 'Segoe UI', Roboto, sans-serif", size: 12 },
        },
      },
      y: {
        // Sin series visibles en un eje (se apagaron desde la leyenda), el eje se va.
        display: 'auto' as const,
        beginAtZero: false,
        grid: { color: borderColor },
        ticks: {
          color: textSecondary,
          font: { family: "'system-ui', '-apple-system', 'Segoe UI', Roboto, sans-serif", size: 12 },
        },
        ...(axisTitles?.y ? { title: axisTitleConfig(axisTitles.y, textSecondary) } : {}),
      },
      // Secondary axis — only created when any dataset opts in via yAxisID: 'y1'.
      // Used to plot % / index metrics (BMI, % fat, % water) on a readable scale
      // alongside kg-scale series (weight, muscle mass) on the left.
      ...(datasets.some(d => d.yAxisID === 'y1')
        ? {
            y1: {
              display: 'auto' as const,
              position: 'right' as const,
              beginAtZero: false,
              grid: { drawOnChartArea: false },
              ticks: {
                color: textSecondary,
                font: { family: "'system-ui', '-apple-system', 'Segoe UI', Roboto, sans-serif", size: 12 },
              },
              ...(axisTitles?.y1 ? { title: axisTitleConfig(axisTitles.y1, textSecondary) } : {}),
            },
          }
        : {}),
    },
  };

  // Transform datasets to add fill gradient and point styling
  const styledDatasets = datasets.map(dataset => ({
    ...dataset,
    data: timestamps ? dataset.data.map((y, i) => ({ x: timestamps[i], y })) : dataset.data,
    fill: dataset.fill ?? true,
    tension: 0.3,
    backgroundColor: dataset.flat
      ? dataset.backgroundColor
      : (context: { chart: Chart }) => createGradientFill(dataset.borderColor, context),
    borderWidth: 2,
    borderDash: dataset.borderDash,
    pointRadius: dataset.pointRadius ?? 4,
    pointHoverRadius: (dataset.pointRadius ?? 4) === 0 ? 0 : 6,
    ...(dataset.pointStyles ? { pointStyle: dataset.pointStyles } : {}),
    pointBackgroundColor: dataset.pointBackgroundColors ?? dataset.borderColor,
    pointBorderColor: dataset.pointBorderColors ?? bgElevation3,
    pointBorderWidth: 2,
    spanGaps: true,
  }));

  return {
    type: 'line',
    data: { labels: timestamps ? [] : labels, datasets: styledDatasets as ChartConfiguration<'line'>['data']['datasets'] },
    options: chartOptions,
  };
}

/** Paleta derivada de los tokens de tema para gráficas de barras. */
export interface ChartTheme {
  textSecondary: string;
  borderColor: string;
  surface: string;
}

export function chartTheme(): ChartTheme {
  const cssVariables = getComputedStyle(document.documentElement);
  return {
    textSecondary: cssVariables.getPropertyValue('--tui-text-secondary').trim() || '#64748b',
    borderColor: cssVariables.getPropertyValue('--tui-border').trim() || '#e2e8f0',
    surface: cssVariables.getPropertyValue('--tui-background-elevation-3').trim() || '#ffffff',
  };
}

export interface BarDatasetInput {
  label: string;
  data: number[];
  color: string;
  /** Highlight the last bucket (the one in progress). */
  highlightLast?: boolean;
}

/**
 * Barras verticales con el mismo lenguaje visual que el resto de gráficas
 * (tooltip de superficie, rejilla suave). La última barra se pinta con el
 * acento sólido y el resto translúcidas, como en el prototipo de Métricas.
 */
export function buildBarChartConfig(
  labels: string[],
  dataset: BarDatasetInput,
  axisTitles?: ChartAxisTitles
): ChartConfiguration<'bar'> {
  const theme = chartTheme();

  return {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: dataset.label,
          data: dataset.data,
          backgroundColor: labels.map((_, i) =>
            dataset.highlightLast && i === labels.length - 1
              ? dataset.color
              : hexToRgba(dataset.color, 0.28)
          ),
          hoverBackgroundColor: hexToRgba(dataset.color, 0.85),
          borderColor: dataset.color,
          borderWidth: 0,
          borderRadius: 6,
          maxBarThickness: 34,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { intersect: false, mode: 'index' },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: theme.surface,
          titleColor: theme.textSecondary,
          bodyColor: theme.textSecondary,
          borderColor: theme.borderColor,
          borderWidth: 1,
          padding: 8,
          displayColors: false,
          titleFont: { weight: 'bold' as const, size: 12 },
          bodyFont: { size: 12 },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: { maxRotation: 45, color: theme.textSecondary, font: { size: 12 } },
        },
        y: {
          beginAtZero: true,
          grid: { color: theme.borderColor },
          ticks: { color: theme.textSecondary, font: { size: 12 } },
          ...(axisTitles?.y ? { title: axisTitleConfig(axisTitles.y, theme.textSecondary) } : {}),
        },
      },
    },
  };
}
