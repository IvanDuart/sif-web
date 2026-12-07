import { BodyMeasurementDto } from '../../core/api/models/body-measurement.model';

/**
 * Kilogramos de masa muscular a partir del porcentaje que registra la báscula.
 * No hay una medida directa en kg: se deriva del peso de la misma toma.
 */
export function muscleMassKg(
  musclePct: number | null | undefined,
  weightKg: number | null | undefined
): number | null {
  if (musclePct == null || weightKg == null || weightKg <= 0) return null;
  return Math.round((musclePct / 100) * weightKg * 10) / 10;
}

/**
 * Medición que aporta el informe vigente. Se elige por fecha entre todas las
 * cargadas, no por posición: la lista se repagina y `muscleMassPct` debe salir
 * de la misma toma que el informe para no mezclar porcentajes y pesos.
 */
export function latestMeasurementWithComposition(
  measurements: readonly BodyMeasurementDto[]
): BodyMeasurementDto | null {
  return measurements
    .filter((measurement) => !!measurement.bodyCompositionReport)
    .reduce<BodyMeasurementDto | null>((best, measurement) => {
      if (!best) return measurement;
      return new Date(measurement.measuredAt).getTime() > new Date(best.measuredAt).getTime()
        ? measurement
        : best;
    }, null);
}
