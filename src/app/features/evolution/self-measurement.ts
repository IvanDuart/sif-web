import { HttpErrorResponse } from '@angular/common/http';

import { CreateBodyMeasurementRequest, MeasurementPoint } from '../../core/api/models/body-measurement.model';
import { MEASUREMENT_NOT_EDITABLE_CODE } from '../../core/api/services/body-measurement.api';
import { problemDetailCode } from '../../core/http/error.interceptor';

/**
 * Lo que el paciente puede anotar de sí mismo, como en la app: el peso es
 * obligatorio y el resto («Más medidas») opcional. Los límites son los de la app.
 */
export const SELF_MEASUREMENT_FIELDS = [
  { field: 'weightKg', labelKey: 'evolution.weight', unit: 'kg', min: 1, max: 500 },
  { field: 'waistCm', labelKey: 'evolution.perimeter_waist', unit: 'cm', min: 0, max: 300 },
  { field: 'hipsCm', labelKey: 'evolution.perimeter_hips', unit: 'cm', min: 0, max: 300 },
  { field: 'bodyFatPct', labelKey: 'evolution.fat_pct', unit: '%', min: 0, max: 100 },
  { field: 'muscleMassPct', labelKey: 'evolution.muscle', unit: '%', min: 0, max: 100 },
  { field: 'chestCm', labelKey: 'evolution.perimeter_chest', unit: 'cm', min: 0, max: 300 },
  { field: 'contourCm', labelKey: 'evolution.perimeter_contour', unit: 'cm', min: 0, max: 300 },
  { field: 'armCm', labelKey: 'evolution.perimeter_arm', unit: 'cm', min: 0, max: 150 },
] as const;

export type SelfMeasurementField = (typeof SELF_MEASUREMENT_FIELDS)[number]['field'];
export type SelfMeasurementValues = Record<SelfMeasurementField, number | null>;

/** Campos opcionales: si una toma ya trae alguno, el formulario abre «Más medidas». */
export const OPTIONAL_SELF_FIELDS = SELF_MEASUREMENT_FIELDS.slice(1).map((def) => def.field);

/**
 * Cuerpo del alta o la corrección. El `PUT` es un reemplazo completo: el agua
 * corporal no está en el formulario, así que se conserva la de la toma original
 * en vez de borrarla.
 */
export function buildSelfMeasurementRequest(
  values: SelfMeasurementValues,
  measuredAt: Date,
  existing: MeasurementPoint | null
): CreateBodyMeasurementRequest {
  const request: CreateBodyMeasurementRequest = { measuredAt: measuredAt.toISOString() };
  for (const { field } of SELF_MEASUREMENT_FIELDS) {
    request[field] = values[field] ?? null;
  }
  request.bodyWaterPct = existing?.bodyWaterPct ?? null;
  return request;
}

/**
 * La toma ya no es editable por el paciente (revisada, o del profesional). Un
 * `403` sin código viene de backends antiguos; con otro código (pausa, alta) es
 * otra cosa y se trata como error genérico.
 */
export function isNotEditableByPatient(error: unknown): boolean {
  if (!(error instanceof HttpErrorResponse) || error.status !== 403) return false;
  const code = problemDetailCode(error);
  return code === null || code === MEASUREMENT_NOT_EDITABLE_CODE;
}
