import {
  BmiClassification,
  BodyCompositionReport,
  BodyFatClassification,
  BodyMeasurementDto,
  BodySegment,
  LateralSymmetryResult,
  MeasurementSource,
  SegmentalResult,
} from '../../core/api/models/body-measurement.model';

/**
 * Informe de composición corporal (ver GLOSSARY.md): la lectura clínica de una
 * medición, igual en la ficha del nutricionista y en «Mi informe» del paciente.
 *
 * Un solo punto de entrada, `bodyCompositionReportView`, decide de qué medición
 * sale el informe, deriva los valores que faltan, clasifica contra los rangos
 * del paciente y resuelve el análisis segmental y la simetría. Es puro: devuelve
 * claves i18n y números, nunca texto traducido.
 */

export type SegmentalMode = 'lean' | 'fat';
export type RangeStatus = 'below' | 'inside' | 'above';
export type BadgeAppearance = 'positive' | 'warning' | 'negative' | 'info' | 'neutral';
/** Tono semántico; cada pantalla decide su clase o color. */
export type ReportTone = 'ok' | 'warn' | 'err' | 'info' | 'none';

export interface BodyCompositionReportInput {
  /** Mediciones cargadas, en cualquier orden. Se elige la más reciente que tenga informe. */
  measurements: readonly (BodyMeasurementDto | null | undefined)[];
  /** Instantánea del perfil (`userTenantProfile.bodyCompositionReport`), solo como último recurso. */
  snapshot?: BodyCompositionReport | null;
  /** Vista del análisis segmental. Por defecto, masa magra. */
  segmentalMode?: SegmentalMode;
}

/** Banda del rango normal *de este paciente* y su valor, en una escala 0–100. */
export interface RangeBar {
  status: RangeStatus;
  bandStart: number;
  bandWidth: number;
  marker: number;
}

export interface I18nText {
  key: string;
  params: Record<string, string | number>;
}

export type CompositionCellId = 'fat_mass' | 'lean_mass' | 'muscle_mass' | 'water_mass' | 'bmi' | 'body_fat' | 'visceral_fat';

/** Celda de la cuadrícula de composición de la ficha. */
export interface CompositionCell {
  id: CompositionCellId;
  labelKey: string;
  value: number | null;
  unit: string;
  /** Dato secundario, como los kilos aproximados de masa muscular. */
  secondary: I18nText | null;
  /** Clasificación ya localizada por el backend (IMC, % grasa). */
  classificationText: string | null;
  /** Clasificación propia del front, cuando no la da el backend. */
  classificationKey: string | null;
  /** `unknown` sin valor o sin rango que lo clasifique. */
  status: RangeStatus | 'unknown';
  badgeAppearance: BadgeAppearance;
  /** Tono de la marca sobre la banda. */
  tone: ReportTone;
  /** `null` cuando no hay valor o el concepto no tiene rango (masa muscular). */
  bar: RangeBar | null;
  ref: I18nText;
  descriptionKey: string;
  source: MeasurementSource | null;
  carriedFrom: string | null;
}

/** Fila de «Rangos de referencia» del paciente. */
export interface RangeRow {
  labelKey: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  bar: RangeBar;
}

/** Zona del análisis segmental, ya resuelta para la vista activa. */
export interface SegmentView {
  segment: BodySegment;
  label: string;
  /** `fatPct` de la zona: el de la báscula o, si falta, grasa sobre masa total. */
  fatPct: number | null;
  fatMassKg: number;
  leanMassKg: number;
  /** La masa total sale del reparto anatómico, no de la báscula. */
  estimatedMass: boolean;
  /** `false` en el tronco: no tiene contralateral. */
  hasPair: boolean;
  /** Alerta de asimetría del par, en grasa o en masa magra. Igual en las dos vistas. */
  alert: boolean;
  tone: 'ok' | 'err' | 'none';
  /** Estado de simetría del par en la vista activa. */
  status: { key: string; value: number | null };
  /** Valor destacado en la vista activa. */
  primaryText: string;
  /** Dato secundario (kg de grasa) en la vista de grasa. */
  secondaryText: string | null;
  /** Barra en kg de masa magra; `null` en la vista de grasa (los % no se comparan entre zonas). */
  barPct: number | null;
}

/** Par de extremidades con qué ejes se pueden enseñar. */
export interface SymmetryPairView extends LateralSymmetryResult {
  showFat: boolean;
  showLean: boolean;
}

export interface SymmetryNote {
  tone: 'ok' | 'err' | 'info';
  key: string;
  params: Record<string, string | number>;
}

export interface BodyCompositionReportView {
  report: BodyCompositionReport;
  /** Medición de la que sale el informe; `null` si viene de la instantánea del perfil. */
  measurement: BodyMeasurementDto | null;
  measuredAt: string | null;
  /** Algún valor (masa ósea, grasa visceral) se heredó de una toma anterior. */
  carriedForward: boolean;

  weightKg: number | null;
  bodyFatPct: number | null;
  bodyFatBadge: BadgeAppearance;
  bmi: number | null;
  bmiBadge: BadgeAppearance;
  fatMassKg: number | null;
  leanMassKg: number | null;
  waterPct: number | null;
  musclePct: number | null;
  /** Derivados del % de la misma toma: no hay medida directa en kg. */
  muscleKg: number | null;
  boneMassKg: number | null;
  visceralFat: number | null;
  frameDescription: string | null;

  cells: CompositionCell[];
  ranges: RangeRow[];
  segments: SegmentView[];
  hasEstimatedSegmentalMass: boolean;
  pairs: SymmetryPairView[];
  notes: SymmetryNote[];
}

export function bodyCompositionReportView(input: BodyCompositionReportInput): BodyCompositionReportView | null {
  const measurement = latestWithReport(input.measurements);
  // El backend recalcula el informe en cada lectura de la medición; la instantánea
  // del perfil solo se reescribe al pulsar «Calcular» y puede ser anterior a la v2.
  const report = measurement?.bodyCompositionReport || input.snapshot || null;
  if (!report) return null;

  const mode = input.segmentalMode ?? 'lean';
  const weightKg = report.patient?.weightKg ?? measurement?.weightKg ?? null;
  const bodyFatPct = measurement?.bodyFatPct ?? derivedFatPct(report);
  const musclePct = measurement?.muscleMassPct ?? null;
  const muscleKg = muscleMassKg(musclePct, weightKg);
  const waterPct = measurement?.bodyWaterPct ?? asPctOfWeight(report.global?.waterMassKg, weightKg);
  const segments = segmentViews(report, mode);

  return {
    report,
    measurement,
    measuredAt: measurement?.measuredAt ?? report.calculatedAt ?? null,
    carriedForward:
      report.global?.visceralFatSource === 'CARRIED_FORWARD' ||
      report.global?.boneComposition?.source === 'CARRIED_FORWARD',
    weightKg,
    bodyFatPct,
    bodyFatBadge: fatBadgeAppearance(report.global?.bodyFatClassification),
    bmi: report.global?.bmi ?? null,
    bmiBadge: bmiBadgeAppearance(report.global?.bmiClassification),
    fatMassKg: report.global?.fatMassKg ?? null,
    leanMassKg: report.global?.fatFreeMassKg ?? null,
    waterPct,
    musclePct,
    muscleKg,
    boneMassKg: report.global?.boneComposition?.boneMassKg ?? null,
    visceralFat: report.global?.visceralFatLevel ?? null,
    frameDescription: report.bodyFrame?.localizedDescription || null,
    cells: compositionCells(report, weightKg, bodyFatPct, musclePct, muscleKg),
    ranges: rangeRows(report, weightKg, bodyFatPct, waterPct),
    segments,
    hasEstimatedSegmentalMass: segments.some((segment) => segment.estimatedMass),
    pairs: symmetryPairs(report),
    notes: symmetryNotes(report),
  };
}

// ── Elección de la medición y valores derivados ────────────────────────────

/** Por fecha, no por posición: las listas se repaginan y llegan en cualquier orden. */
function latestWithReport(measurements: readonly (BodyMeasurementDto | null | undefined)[]): BodyMeasurementDto | null {
  return measurements.reduce<BodyMeasurementDto | null>((best, measurement) => {
    if (!measurement?.bodyCompositionReport) return best;
    if (!best) return measurement;
    return new Date(measurement.measuredAt).getTime() > new Date(best.measuredAt).getTime() ? measurement : best;
  }, null);
}

function asPctOfWeight(valueKg: number | null | undefined, weightKg: number | null | undefined): number | null {
  if (valueKg == null || weightKg == null || weightKg <= 0) return null;
  return (valueKg / weightKg) * 100;
}

function derivedFatPct(report: BodyCompositionReport): number | null {
  const pct = asPctOfWeight(report.global?.fatMassKg, report.patient?.weightKg);
  return pct == null ? null : Math.round(pct * 10) / 10;
}

function muscleMassKg(musclePct: number | null, weightKg: number | null): number | null {
  if (musclePct == null || weightKg == null || weightKg <= 0) return null;
  return Math.round((musclePct / 100) * weightKg * 10) / 10;
}

// ── Clasificaciones ────────────────────────────────────────────────────────

/** Sale del enum, nunca del texto traducido. */
function fatBadgeAppearance(classification: BodyFatClassification | null | undefined): BadgeAppearance {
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

function bmiBadgeAppearance(classification: BmiClassification | null | undefined): BadgeAppearance {
  switch (classification) {
    case 'NORMAL':
      return 'positive';
    case 'UNDERWEIGHT':
      return 'info';
    case 'OVERWEIGHT':
      return 'warning';
    case null:
    case undefined:
      return 'neutral';
    default:
      return 'negative';
  }
}

/**
 * Dónde cae un valor dentro del rango normal. La escala cubre el rango más un
 * margen y se estira si el valor se sale: una marca pegada al borde no diría
 * cuánto se sale. Cada barra tiene su propia escala (como en la app).
 */
function rangeBar(value: number | null | undefined, min: number | null | undefined, max: number | null | undefined): RangeBar | null {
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

// ── Cuadrícula de composición ──────────────────────────────────────────────

interface CellDef {
  id: CompositionCellId;
  labelKey: string;
  value: number | null;
  unit: string;
  /** `null` = sin rango que lo clasifique. */
  band: { lo: number; hi: number } | null;
  secondary?: I18nText | null;
  classificationText?: string | null;
  classificationKey?: string | null;
  classificationBadge?: BadgeAppearance;
  ref: I18nText;
  descriptionKey: string;
  source?: MeasurementSource | null;
  carriedFrom?: string | null;
}

function compositionCells(
  report: BodyCompositionReport,
  weightKg: number | null,
  bodyFatPct: number | null,
  musclePct: number | null,
  muscleKg: number | null,
): CompositionCell[] {
  const global = report.global;
  if (!global) return [];
  const ranges = report.referenceRanges;
  const weight = weightKg ?? 0;

  // Sin rangos del backend, bandas genéricas proporcionales al peso.
  const fatPctLo = ranges?.fatMassPctMin ?? 21;
  const fatPctHi = ranges?.fatMassPctMax ?? 33;
  const fatLo = (fatPctLo / 100) * weight;
  const fatHi = (fatPctHi / 100) * weight;
  const leanLo = ranges?.fatFreeMassMinKg ?? weight * 0.67;
  const leanHi = ranges?.fatFreeMassMaxKg ?? weight * 0.79;
  const waterLo = ranges?.waterMassMinKg ?? weight * 0.45;
  const waterHi = ranges?.waterMassMaxKg ?? weight * 0.6;

  const defs: CellDef[] = [
    {
      id: 'fat_mass',
      labelKey: 'measurements.fat_mass',
      value: global.fatMassKg ?? null,
      unit: 'kg',
      band: { lo: fatLo, hi: fatHi },
      ref: { key: 'measurements.ref_fat_mass', params: { min: fatLo.toFixed(1), max: fatHi.toFixed(1), pmin: fatPctLo, pmax: fatPctHi } },
      descriptionKey: 'measurements.definition_fat_mass',
    },
    {
      id: 'lean_mass',
      labelKey: 'measurements.lean_mass',
      value: global.fatFreeMassKg ?? null,
      unit: 'kg',
      band: { lo: leanLo, hi: leanHi },
      ref: { key: 'measurements.ref_lean_mass', params: { min: leanLo.toFixed(1), max: leanHi.toFixed(1) } },
      descriptionKey: 'measurements.definition_lean_mass',
    },
    {
      id: 'muscle_mass',
      labelKey: 'measurements.composition_muscle_mass',
      value: musclePct,
      unit: '%',
      band: null,
      secondary: muscleKg != null ? { key: 'measurements.approx_kg', params: { value: muscleKg.toFixed(1) } } : null,
      classificationKey: 'measurements.source_scale',
      classificationBadge: 'neutral',
      ref: { key: 'measurements.ref_muscle_mass', params: {} },
      descriptionKey: 'measurements.definition_muscle_mass',
    },
    {
      id: 'water_mass',
      labelKey: 'measurements.water_mass',
      value: global.waterMassKg ?? null,
      unit: 'L',
      band: { lo: waterLo, hi: waterHi },
      ref: { key: 'measurements.ref_water', params: { min: waterLo.toFixed(1), max: waterHi.toFixed(1) } },
      descriptionKey: 'measurements.definition_water_mass',
    },
    {
      id: 'bmi',
      labelKey: 'measurements.bmi',
      value: global.bmi ?? null,
      unit: '',
      band: { lo: 18.5, hi: 24.9 },
      classificationText: global.localizedBmiClassification ?? null,
      classificationBadge: bmiBadgeAppearance(global.bmiClassification),
      ref: { key: 'measurements.ref_bmi', params: {} },
      descriptionKey: 'measurements.definition_bmi',
    },
    {
      id: 'body_fat',
      labelKey: 'measurements.body_fat',
      value: bodyFatPct,
      unit: '%',
      band: { lo: fatPctLo, hi: fatPctHi },
      classificationText: global.localizedBodyFatClassification ?? null,
      classificationBadge: fatBadgeAppearance(global.bodyFatClassification),
      ref: { key: 'measurements.ref_body_fat', params: { min: fatPctLo, max: fatPctHi } },
      descriptionKey: 'measurements.definition_body_fat',
    },
    {
      id: 'visceral_fat',
      labelKey: 'measurements.visceral_fat',
      // Desde la v2 el backend ya no estima el VFL: llega medido, arrastrado o `null`.
      value: global.visceralFatLevel ?? null,
      unit: '',
      band: { lo: 1, hi: 9 },
      ref: { key: 'measurements.ref_visceral', params: {} },
      descriptionKey: 'measurements.definition_visceral_fat',
      source: global.visceralFatSource ?? null,
      carriedFrom: global.visceralFatCarriedFrom ?? null,
    },
  ];

  return defs.map((def) => {
    const bar = def.band ? rangeBar(def.value, def.band.lo, def.band.hi) : null;
    const status = bar?.status ?? 'unknown';
    // Más masa magra de la cuenta no es un problema: se informa, no se alerta.
    const leanAbove = def.id === 'lean_mass' && status === 'above';
    const hasClassification = !!(def.classificationText || def.classificationKey);
    return {
      id: def.id,
      labelKey: def.labelKey,
      value: def.value,
      unit: def.unit,
      secondary: def.secondary ?? null,
      classificationText: def.classificationText ?? null,
      classificationKey: def.classificationKey ?? null,
      status,
      badgeAppearance: hasClassification
        ? (def.classificationBadge ?? 'neutral')
        : leanAbove
          ? 'info'
          : rangeBadge(status),
      tone: leanAbove ? 'info' : rangeTone(status),
      bar,
      ref: def.ref,
      descriptionKey: def.descriptionKey,
      source: def.source ?? null,
      carriedFrom: def.carriedFrom ?? null,
    };
  });
}

function rangeBadge(status: RangeStatus | 'unknown'): BadgeAppearance {
  switch (status) {
    case 'inside':
      return 'positive';
    case 'below':
    case 'above':
      return 'warning';
    default:
      return 'neutral';
  }
}

function rangeTone(status: RangeStatus | 'unknown'): ReportTone {
  switch (status) {
    case 'inside':
      return 'ok';
    case 'below':
      return 'warn';
    case 'above':
      return 'err';
    default:
      return 'none';
  }
}

// ── Rangos de referencia del paciente ──────────────────────────────────────

function rangeRows(
  report: BodyCompositionReport,
  weightKg: number | null,
  bodyFatPct: number | null,
  waterPct: number | null,
): RangeRow[] {
  const ranges = report.referenceRanges;
  if (!ranges) return [];
  const rows: RangeRow[] = [];
  const push = (labelKey: string, value: number | null | undefined, unit: string, min: number | null, max: number | null) => {
    const bar = rangeBar(value, min, max);
    if (bar) rows.push({ labelKey, value: value as number, unit, min: min as number, max: max as number, bar });
  };
  push('body_report.weight', weightKg, 'kg', ranges.normalWeightMinKg, ranges.normalWeightMaxKg);
  push('body_report.body_fat', bodyFatPct, '%', ranges.fatMassPctMin, ranges.fatMassPctMax);
  push('body_report.lean_mass', report.global?.fatFreeMassKg, 'kg', ranges.fatFreeMassMinKg, ranges.fatFreeMassMaxKg);
  // El agua se enseña en %, como la da la báscula; la banda del backend (kg) se
  // pasa a % con el mismo peso con el que él la calculó.
  push('body_report.water', waterPct, '%', asPctOfWeight(ranges.waterMassMinKg, weightKg), asPctOfWeight(ranges.waterMassMaxKg, weightKg));
  push('body_report.bone_mass', report.global?.boneComposition?.boneMassKg, 'kg', ranges.boneMassMinKg, ranges.boneMassMaxKg);
  return rows;
}

// ── Análisis segmental y simetría ──────────────────────────────────────────

/** Orden anatómico: cada extremidad junto a su contralateral. */
const SEGMENT_ORDER: BodySegment[] = ['TRUNK', 'RIGHT_ARM', 'LEFT_ARM', 'RIGHT_LEG', 'LEFT_LEG'];

/**
 * Simetría del par al que pertenece la zona, tal y como la calcula el backend.
 * `null` en el tronco, o cuando no se midieron los dos lados.
 */
function pairOf(report: BodyCompositionReport, segment: BodySegment): LateralSymmetryResult | null {
  if (segment === 'RIGHT_ARM' || segment === 'LEFT_ARM') return report.symmetry?.upperLimbs ?? null;
  if (segment === 'RIGHT_LEG' || segment === 'LEFT_LEG') return report.symmetry?.lowerLimbs ?? null;
  return null;
}

/**
 * El único porcentaje que envía la API. No se deriva un «% magro» como
 * `100 − fatPct`: invertiría la lectura clínica.
 */
function segmentFatPct(segment: SegmentalResult): number | null {
  return segment.fatPct ?? (segment.totalMassKg > 0 ? (segment.fatMassKg / segment.totalMassKg) * 100 : null);
}

/** Zonas con lectura, en orden anatómico. Desde la v2 el backend puede mandar solo algunas. */
function segmentViews(report: BodyCompositionReport, mode: SegmentalMode): SegmentView[] {
  const present = new Map<BodySegment, SegmentalResult>();
  Object.values(report.segmentalAnalysis ?? {}).forEach((segment) => {
    if (segment) present.set(segment.segment, segment);
  });
  const ordered = SEGMENT_ORDER.flatMap((id) => (present.has(id) ? [present.get(id)!] : []));
  const maxLean = Math.max(...ordered.map((segment) => segment.leanMassKg), 0) || 1;
  const leanMode = mode === 'lean';

  return ordered.map((segment) => {
    const pair = pairOf(report, segment.segment);
    const alert = pair?.asymmetricAlert === true;
    const fatPct = segmentFatPct(segment);
    return {
      segment: segment.segment,
      label: segment.localizedSegmentName || segment.segment,
      fatPct,
      fatMassKg: segment.fatMassKg,
      leanMassKg: segment.leanMassKg,
      estimatedMass: segment.totalMassSource === 'ESTIMATED',
      hasPair: segment.segment !== 'TRUNK',
      alert,
      tone: alert ? 'err' : pair ? 'ok' : 'none',
      status: segmentStatus(pair, mode),
      primaryText: leanMode
        ? `${segment.leanMassKg.toFixed(2)} kg`
        : fatPct != null ? `${fatPct.toFixed(1)} %` : '—',
      secondaryText: leanMode ? null : `${segment.fatMassKg.toFixed(2)} kg`,
      barPct: leanMode ? Math.max(4, Math.min(100, (segment.leanMassKg / maxLean) * 100)) : null,
    };
  });
}

/**
 * Estado del par en la vista activa. El informe mide dos magnitudes distintas:
 * grasa en puntos porcentuales y masa magra en %, solo si es comparable. Nunca
 * se mezclan, y una asimetría de grasa no se tapa al mirar la masa magra.
 */
function segmentStatus(pair: LateralSymmetryResult | null, mode: SegmentalMode): { key: string; value: number | null } {
  const notEvaluated = { key: 'measurements.symmetry_not_evaluated_short', value: null };
  const inside = { key: 'measurements.range_status_inside', value: null };
  if (!pair) return notEvaluated;
  const round = (v: number) => Math.round(v * 10) / 10;

  if (mode === 'fat') {
    if (pair.fatPctDiffPoints == null) return notEvaluated;
    return pair.fatPctAlert ? { key: 'measurements.asymmetry_points', value: round(pair.fatPctDiffPoints) } : inside;
  }

  const fatPoints = pair.fatPctDiffPoints != null ? round(pair.fatPctDiffPoints) : null;
  if (!pair.leanMassComparable || pair.leanMassDiffPct == null) {
    return pair.fatPctAlert && fatPoints != null
      ? { key: 'measurements.lean_not_comparable_fat_alert', value: fatPoints }
      : { key: 'measurements.lean_not_comparable_short', value: null };
  }
  if (pair.leanMassAlert) return { key: 'measurements.asymmetry_pct', value: round(pair.leanMassDiffPct) };
  return pair.fatPctAlert && fatPoints != null ? { key: 'measurements.fat_asymmetry_points', value: fatPoints } : inside;
}

/** Pares de extremidades comparables (superiores e inferiores). */
function symmetryPairs(report: BodyCompositionReport): SymmetryPairView[] {
  return [report.symmetry?.upperLimbs, report.symmetry?.lowerLimbs]
    .filter((pair): pair is LateralSymmetryResult => !!pair)
    .map((pair) => ({
      ...pair,
      showFat: pair.rightFatPct != null && pair.leftFatPct != null,
      // Que la masa magra no sea comparable no silencia la alerta de grasa: son dos ejes.
      showLean: pair.leanMassComparable && pair.rightLeanMassKg != null && pair.leftLeanMassKg != null,
    }));
}

/** Notas clínicas de simetría: informan de las dos magnitudes en cualquier vista. */
function symmetryNotes(report: BodyCompositionReport): SymmetryNote[] {
  const symmetry = report.symmetry;
  const pairs: { part: 'arms' | 'legs'; result: LateralSymmetryResult | null | undefined }[] = [
    { part: 'arms', result: symmetry?.upperLimbs },
    { part: 'legs', result: symmetry?.lowerLimbs },
  ];
  const notes: SymmetryNote[] = [];
  pairs.forEach(({ part, result }) => {
    if (!result) {
      // Sin % de grasa en los dos lados el backend no evalúa el par en absoluto.
      notes.push({ tone: 'info', key: `measurements.seg_pair_unavailable_${part}`, params: {} });
      return;
    }
    if (result.fatPctDiffPoints != null) {
      notes.push({
        tone: result.fatPctAlert ? 'err' : 'ok',
        key: `measurements.seg_fat_${result.fatPctAlert ? 'alert' : 'ok'}_${part}`,
        params: { points: Math.round(result.fatPctDiffPoints * 10) / 10, threshold: symmetry?.fatPctThresholdPoints ?? 5 },
      });
    }
    if (!result.leanMassComparable || result.leanMassDiffPct == null) {
      notes.push({ tone: 'info', key: `measurements.seg_lean_not_comparable_${part}`, params: {} });
      return;
    }
    notes.push({
      tone: result.leanMassAlert ? 'err' : 'ok',
      key: `measurements.seg_lean_${result.leanMassAlert ? 'alert' : 'ok'}_${part}`,
      params: { pct: Math.round(result.leanMassDiffPct * 10) / 10, threshold: symmetry?.thresholdPct ?? 5 },
    });
  });
  return notes;
}
