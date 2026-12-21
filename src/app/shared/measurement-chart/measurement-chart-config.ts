import type { ChartConfiguration } from 'chart.js/auto';

import { MeasurementPoint, isPendingReview, measurementOrigin } from '../../core/api/models/body-measurement.model';
import { ChartMetricSeries, METRIC_SERIES, buildChartConfig, pendingReviewColor } from '../utils/chart-config';
import { MeasurementChartKind, isSeriesVisible, saveVisibleSeries } from '../utils/chart-series-prefs';

/**
 * Gráfica de evolución (ver GLOSSARY.md): la serie temporal de las mediciones
 * de un paciente, igual en la ficha y en «Mi evolución». Seam interna del
 * componente `MeasurementChart`: aquí no hay canvas ni DOM más allá de los
 * tokens de color que lee `buildChartConfig`.
 */

export type { MeasurementChartKind } from '../utils/chart-series-prefs';
export type MetricField = ChartMetricSeries['field'];

/** Métrica de una vista de la gráfica. */
export interface MeasurementMetric {
  field: MetricField;
  labelKey: string;
  unit: string;
  /** `true` cuando subir es una mejora (masa muscular, agua). */
  higherIsBetter: boolean;
  /** La serie que se enciende de partida y la cifra destacada del historial. */
  primary?: boolean;
  /**
   * El cambio se enseña en tono neutro, sin juzgarlo como mejora o empeora:
   * peso e IMC (guía §2, lenguaje no moralizante).
   */
  neutral?: boolean;
}

/** Métricas de cada vista, en el orden en que se listan. */
export const MEASUREMENT_METRICS: Record<MeasurementChartKind, readonly MeasurementMetric[]> = {
  composition: [
    { field: 'weightKg', labelKey: 'evolution.weight', unit: 'kg', higherIsBetter: false, primary: true, neutral: true },
    { field: 'bmi', labelKey: 'measurements.bmi', unit: '', higherIsBetter: false, neutral: true },
    { field: 'bodyFatPct', labelKey: 'evolution.fat_pct', unit: '%', higherIsBetter: false },
    { field: 'muscleMassPct', labelKey: 'evolution.muscle', unit: '%', higherIsBetter: true },
    { field: 'bodyWaterPct', labelKey: 'evolution.water_pct', unit: '%', higherIsBetter: true },
  ],
  anthropometry: [
    { field: 'waistCm', labelKey: 'evolution.perimeter_waist', unit: 'cm', higherIsBetter: false, primary: true },
    { field: 'chestCm', labelKey: 'evolution.perimeter_chest', unit: 'cm', higherIsBetter: false },
    { field: 'hipsCm', labelKey: 'evolution.perimeter_hips', unit: 'cm', higherIsBetter: false },
    { field: 'contourCm', labelKey: 'evolution.perimeter_contour', unit: 'cm', higherIsBetter: false },
    { field: 'armCm', labelKey: 'evolution.perimeter_arm', unit: 'cm', higherIsBetter: false },
  ],
};

/** Métrica principal de una vista. */
export function primaryMetric(kind: MeasurementChartKind): MeasurementMetric {
  const metrics = MEASUREMENT_METRICS[kind];
  return metrics.find((metric) => metric.primary) ?? metrics[0];
}

export interface MeasurementChartOptions {
  translate: (key: string) => string;
  locale: string;
}

/**
 * Configuración de Chart.js para una vista. Ordena los puntos por fecha (no se
 * fía del orden del backend), marca las tomas del paciente con un rombo y las
 * pendientes de revisión en ámbar, y recuerda qué series se encendieron.
 * `null` si no hay ningún punto.
 */
export function buildMeasurementChart(
  points: readonly MeasurementPoint[],
  kind: MeasurementChartKind,
  options: MeasurementChartOptions,
): ChartConfiguration<'line'> | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime());
  const metrics = new Map(MEASUREMENT_METRICS[kind].map((metric) => [metric.field, metric]));
  const primaryField = primaryMetric(kind).field;

  const pointStyles = sorted.map((point) => (measurementOrigin(point) === 'PATIENT' ? 'rectRot' : 'circle'));
  const rendered = METRIC_SERIES.filter(
    (series) => metrics.has(series.field) && sorted.some((point) => point[series.field] != null),
  );
  const datasets = rendered.map((series) => {
    const unit = metrics.get(series.field)!.unit;
    return {
      label: options.translate(series.label),
      data: sorted.map((point) => point[series.field]),
      borderColor: series.color,
      backgroundColor: series.color,
      // Los % y el IMC van al eje derecho para no aplastar los kg.
      yAxisID: (kind === 'composition' && unit !== 'kg' ? 'y1' : 'y') as 'y' | 'y1',
      // Solo línea: el relleno bajo el peso dominaba la lectura.
      fill: false,
      // Encendidas: las elegidas en la leyenda (guardadas), o de partida solo la principal.
      hidden: !isSeriesVisible(kind, series.field, primaryField),
      unit: unit ? ` ${unit}` : '',
      pointStyles,
      pointBackgroundColors: sorted.map((point) => (isPendingReview(point) ? pendingReviewColor() : series.color)),
    };
  });

  const renderedFields = rendered.map((series) => series.field as string);
  return buildChartConfig(
    [],
    datasets,
    kind === 'composition' ? { y: 'kg', y1: '% / IMC' } : { y: 'cm' },
    {
      timestamps: sorted.map((point) => new Date(point.measuredAt).getTime()),
      locale: options.locale,
      onLegendToggle: (visible) =>
        saveVisibleSeries(kind, renderedFields, visible.map((i) => renderedFields[i]), [primaryField]),
    },
  );
}
