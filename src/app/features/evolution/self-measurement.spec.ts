import { HttpErrorResponse } from '@angular/common/http';
import { MeasurementPoint } from '../../core/api/models/body-measurement.model';
import { buildSelfMeasurementRequest, isNotEditableByPatient, SelfMeasurementValues } from './self-measurement';

const EMPTY: SelfMeasurementValues = {
  weightKg: null, waistCm: null, hipsCm: null, bodyFatPct: null,
  muscleMassPct: null, chestCm: null, contourCm: null, armCm: null,
};

describe('self-measurement', () => {
  it('sends every form field (full replacement) and keeps the original body water', () => {
    const at = new Date('2026-12-01T08:30:00Z');
    const request = buildSelfMeasurementRequest(
      { ...EMPTY, weightKg: 70.5, waistCm: 80 },
      at,
      { bodyWaterPct: 55 } as MeasurementPoint
    );
    expect(request.weightKg).toBe(70.5);
    expect(request.waistCm).toBe(80);
    expect('hipsCm' in request).toBeTrue();
    expect(request.hipsCm).toBeNull();
    expect(request.bodyWaterPct).toBe(55);
    expect(request.measuredAt).toBe(at.toISOString());
  });

  it('new measurements carry no body water', () => {
    expect(buildSelfMeasurementRequest({ ...EMPTY, weightKg: 60 }, new Date(), null).bodyWaterPct).toBeNull();
  });

  it('recognises the not-editable 403, also without a code, but not other 403s', () => {
    const forbidden = (error: unknown) => new HttpErrorResponse({ status: 403, error });
    expect(isNotEditableByPatient(forbidden({ code: 'error.measurement_not_editable_by_patient' }))).toBeTrue();
    expect(isNotEditableByPatient(forbidden(null))).toBeTrue();
    expect(isNotEditableByPatient(forbidden({ code: 'error.clinical_status_read_only' }))).toBeFalse();
    expect(isNotEditableByPatient(new HttpErrorResponse({ status: 500 }))).toBeFalse();
  });
});
