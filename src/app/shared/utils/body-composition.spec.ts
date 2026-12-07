import { BodyMeasurementDto } from '../../core/api/models/body-measurement.model';
import { latestMeasurementWithComposition, muscleMassKg } from './body-composition';

describe('body composition helpers', () => {
  it('derives muscle kilograms from the measured percentage and the same weight', () => {
    expect(muscleMassKg(40, 72.4)).toBe(29);
    expect(muscleMassKg(33.3, 60)).toBe(20);
  });

  it('does not invent a value when the percentage or weight is missing', () => {
    expect(muscleMassKg(null, 72.4)).toBeNull();
    expect(muscleMassKg(40, null)).toBeNull();
    expect(muscleMassKg(40, 0)).toBeNull();
  });

  it('selects the latest measurement that actually has a report', () => {
    const measurement = (id: string, measuredAt: string, hasReport: boolean) => ({
      id,
      measuredAt,
      bodyCompositionReport: hasReport ? {} : null,
    }) as BodyMeasurementDto;

    const selected = latestMeasurementWithComposition([
      measurement('old', '2024-01-01T00:00:00Z', true),
      measurement('without-report', '2026-01-01T00:00:00Z', false),
      measurement('latest', '2025-01-01T00:00:00Z', true),
    ]);

    expect(selected?.id).toBe('latest');
    expect(latestMeasurementWithComposition([])).toBeNull();
  });
});
