import { MeasurementPoint } from '../../core/api/models/body-measurement.model';
import { CHART_SERIES_PREFS_KEY } from '../utils/chart-series-prefs';
import { pendingReviewColor } from '../utils/chart-config';
import { MEASUREMENT_METRICS, buildMeasurementChart, primaryMetric } from './measurement-chart-config';

function point(measuredAt: string, values: Partial<MeasurementPoint> = {}): MeasurementPoint {
  return {
    measuredAt,
    weightKg: null,
    bodyFatPct: null,
    muscleMassPct: null,
    waistCm: null,
    chestCm: null,
    hipsCm: null,
    contourCm: null,
    armCm: null,
    bodyWaterPct: null,
    bmi: null,
    ...values,
  } as MeasurementPoint;
}

const options = { translate: (key: string) => `t:${key}`, locale: 'es-ES' };

interface XY { x: number; y: number | null }

describe('buildMeasurementChart', () => {
  beforeEach(() => localStorage.removeItem(CHART_SERIES_PREFS_KEY));
  afterEach(() => localStorage.removeItem(CHART_SERIES_PREFS_KEY));

  it('is null without points', () => {
    expect(buildMeasurementChart([], 'composition', options)).toBeNull();
  });

  it('orders points by date whatever order the backend sends', () => {
    const config = buildMeasurementChart(
      [
        point('2026-03-01T10:00:00Z', { weightKg: 70 }),
        point('2026-01-01T10:00:00Z', { weightKg: 72 }),
        point('2026-02-01T10:00:00Z', { weightKg: 71 }),
      ],
      'composition',
      options,
    )!;
    const weight = config.data.datasets[0].data as unknown as XY[];
    expect(weight.map((p) => p.y)).toEqual([72, 71, 70]);
    expect(weight[0].x).toBeLessThan(weight[2].x);
  });

  it('renders only the series of the view that have data, with units and axes', () => {
    const config = buildMeasurementChart(
      [point('2026-01-01T10:00:00Z', { weightKg: 70, bodyFatPct: 25, bmi: 22, waistCm: 80 })],
      'composition',
      options,
    )!;
    const datasets = config.data.datasets as unknown as { label: string; yAxisID: string; unit: string; hidden: boolean }[];
    expect(datasets.map((d) => d.label)).toEqual(['t:measurements.series.weight', 't:measurements.series.bmi', 't:measurements.series.body_fat']);
    expect(datasets.map((d) => d.yAxisID)).toEqual(['y', 'y1', 'y1']);
    expect(datasets.map((d) => d.unit)).toEqual([' kg', '', ' %']);
    // Sin preferencia guardada, solo la principal empieza encendida.
    expect(datasets.map((d) => d.hidden)).toEqual([false, true, true]);
  });

  it('keeps every anthropometry series on the left axis', () => {
    const config = buildMeasurementChart([point('2026-01-01T10:00:00Z', { waistCm: 80, hipsCm: 100 })], 'anthropometry', options)!;
    const datasets = config.data.datasets as unknown as { yAxisID: string; unit: string }[];
    expect(datasets.every((d) => d.yAxisID === 'y' && d.unit === ' cm')).toBeTrue();
  });

  it('marks patient entries and those pending review', () => {
    const config = buildMeasurementChart(
      [
        point('2026-01-01T10:00:00Z', { weightKg: 72 }),
        point('2026-02-01T10:00:00Z', { weightKg: 71, source: 'PATIENT', reviewedAt: null }),
      ],
      'composition',
      options,
    )!;
    const weight = config.data.datasets[0] as unknown as { pointStyle: string[]; pointBackgroundColor: string[] };
    expect(weight.pointStyle).toEqual(['circle', 'rectRot']);
    expect(weight.pointBackgroundColor[1]).toBe(pendingReviewColor());
  });

  it('writes dates in the locale it is given', () => {
    const config = buildMeasurementChart([point('2026-11-25T10:00:00Z', { weightKg: 70 })], 'composition', {
      ...options,
      locale: 'en-GB',
    })!;
    const ticks = (config.options!.scales!['x'] as unknown as { ticks: { callback: (v: number) => string } }).ticks;
    expect(ticks.callback(new Date(2026, 10, 25).getTime())).toContain('Nov');
  });
});

describe('measurement chart helpers', () => {
  it('shows weight and BMI changes without judging them', () => {
    const composition = MEASUREMENT_METRICS.composition;
    expect(composition.filter((m) => m.neutral).map((m) => m.field)).toEqual(['weightKg', 'bmi']);
  });

  it('has one primary metric per view', () => {
    expect(primaryMetric('composition').field).toBe('weightKg');
    expect(primaryMetric('anthropometry').field).toBe('waistCm');
    expect(MEASUREMENT_METRICS.composition.filter((m) => m.primary).length).toBe(1);
  });
});
