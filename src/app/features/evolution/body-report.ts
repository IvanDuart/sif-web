import {
  BodyCompositionReport,
  BodyFatClassification,
  BodyMeasurementDto,
  BodySegment,
  LateralSymmetryResult,
  SegmentalResult,
} from '../../core/api/models/body-measurement.model';

/** Kilos como porcentaje del peso. Sin peso no hay porcentaje posible. */
export function asPctOfWeight(valueKg: number | null | undefined, weightKg: number | null | undefined): number | null {
  if (valueKg == null || weightKg == null || weightKg <= 0) return null;
  return (valueKg / weightKg) * 100;
}

/**
 * Agua corporal en %: la medida si viene; si no, los kilos del informe sobre
 * el peso de esa misma toma (la cuenta del backend, al revés).
 */
export function bodyWaterPct(report: BodyCompositionReport, latest: BodyMeasurementDto | null): number | null {
  if (latest?.bodyWaterPct != null) return latest.bodyWaterPct;
  const weight = report.patient?.weightKg ?? latest?.weightKg;
  return asPctOfWeight(report.global?.waterMassKg, weight);
}

/** Algún valor (masa ósea, grasa visceral) se heredó de una toma anterior. */
export function hasCarriedForwardValues(report: BodyCompositionReport): boolean {
  return (
    report.global?.visceralFatSource === 'CARRIED_FORWARD' ||
    report.global?.boneComposition?.source === 'CARRIED_FORWARD'
  );
}

export type RangeStatus = 'below' | 'inside' | 'above';

/** Una fila de «Rangos de referencia», ya posicionada en su escala (0–100). */
export interface RangeBar {
  status: RangeStatus;
  bandStart: number;
  bandWidth: number;
  marker: number;
}

/**
 * Dónde cae un valor dentro del rango normal *de este paciente*. La escala cubre
 * el rango más un margen y se estira si el valor se sale: una marca pegada al
 * borde no diría cuánto se sale. Cada barra tiene su propia escala (como en la app).
 */
export function rangeBar(value: number | null | undefined, min: number | null | undefined, max: number | null | undefined): RangeBar | null {
  if (value == null || min == null || max == null) return null;
  const span = Math.abs(max - min);
  const pad = span === 0 ? 1 : span * 0.35;
  const scaleMin = Math.min(min - pad, value);
  const scaleMax = Math.max(max + pad, value);
  const scale = scaleMax - scaleMin || 1;
  const position = (v: number) => Math.min(100, Math.max(0, ((v - scaleMin) / scale) * 100));
  const bandStart = position(min);
  return {
    status: value < min ? 'below' : value > max ? 'above' : 'inside',
    bandStart,
    bandWidth: Math.max(1, position(max) - bandStart),
    marker: position(value),
  };
}

/** Color del badge de la clasificación de grasa: sale del enum, nunca del texto traducido. */
export function fatBadgeAppearance(
  classification: BodyFatClassification | null | undefined
): 'positive' | 'warning' | 'negative' | 'neutral' {
  switch (classification) {
    case 'NORMAL':
      return 'positive';
    case 'LOW':
    case 'OVERWEIGHT':
      return 'warning';
    case 'OBESE_CLASS_I':
    case 'OBESE_CLASS_II':
    case 'OBESE_CLASS_III':
      return 'negative';
    default:
      return 'neutral';
  }
}

const SEGMENT_ORDER: BodySegment[] = ['TRUNK', 'RIGHT_ARM', 'LEFT_ARM', 'RIGHT_LEG', 'LEFT_LEG'];

/** Zona del análisis segmental, con la alerta de grasa de su par de extremidades. */
export interface SegmentRow extends SegmentalResult {
  pairAlert: boolean;
  estimatedMass: boolean;
}

/** Zonas con lectura, en orden anatómico. El backend puede mandar sólo algunas. */
export function segmentRows(report: BodyCompositionReport): SegmentRow[] {
  const analysis = report.segmentalAnalysis ?? {};
  return SEGMENT_ORDER.flatMap((segment) => {
    const result = analysis[segment];
    if (!result) return [];
    const pair = pairOf(report, segment);
    return [{ ...result, pairAlert: pair?.fatPctAlert ?? false, estimatedMass: result.totalMassSource === 'ESTIMATED' }];
  });
}

function pairOf(report: BodyCompositionReport, segment: BodySegment): LateralSymmetryResult | null {
  if (segment === 'RIGHT_ARM' || segment === 'LEFT_ARM') return report.symmetry?.upperLimbs ?? null;
  if (segment === 'RIGHT_LEG' || segment === 'LEFT_LEG') return report.symmetry?.lowerLimbs ?? null;
  return null;
}

/** Pares de extremidades comparables (superiores e inferiores). */
export function symmetryPairs(report: BodyCompositionReport): LateralSymmetryResult[] {
  return [report.symmetry?.upperLimbs, report.symmetry?.lowerLimbs].filter(
    (pair): pair is LateralSymmetryResult => !!pair
  );
}
