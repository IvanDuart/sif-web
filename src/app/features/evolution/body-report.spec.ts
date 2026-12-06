import { BodyCompositionReport, BodyMeasurementDto } from '../../core/api/models/body-measurement.model';
import { asPctOfWeight, bodyWaterPct, fatBadgeAppearance, hasCarriedForwardValues, rangeBar, segmentRows, symmetryPairs } from './body-report';

function report(overrides: Partial<BodyCompositionReport> = {}): BodyCompositionReport {
  return {
    patient: { gender: 'FEMALE', ageYears: 40, heightCm: 165, weightKg: 60 },
    global: {
      bmi: 22,
      bmiClassification: 'NORMAL',
      localizedBmiClassification: 'Normal',
      fatMassKg: 15,
      fatFreeMassKg: 45,
      waterMassKg: 30,
      boneComposition: { evaluation: 'NORMAL', localizedDescription: '' },
    },
    bodyFrame: { rIndex: 10, frame: 'MEDIUM', localizedDescription: '' },
    segmentalAnalysis: {},
    language: 'es',
    calculatedAt: '2026-11-01T10:00:00Z',
    ...overrides,
  };
}

describe('body-report helpers', () => {
  it('asPctOfWeight needs a positive weight', () => {
    expect(asPctOfWeight(30, 60)).toBe(50);
    expect(asPctOfWeight(30, 0)).toBeNull();
    expect(asPctOfWeight(null, 60)).toBeNull();
  });

  it('bodyWaterPct prefers the measured percentage and falls back to kg over weight', () => {
    expect(bodyWaterPct(report(), { bodyWaterPct: 55 } as BodyMeasurementDto)).toBe(55);
    expect(bodyWaterPct(report(), null)).toBe(50);
  });

  it('detects carried-forward bone or visceral values', () => {
    expect(hasCarriedForwardValues(report())).toBeFalse();
    const r = report();
    r.global.visceralFatSource = 'CARRIED_FORWARD';
    expect(hasCarriedForwardValues(r)).toBeTrue();
  });

  it('rangeBar classifies and keeps the marker inside a stretched scale', () => {
    expect(rangeBar(null, 1, 2)).toBeNull();
    const inside = rangeBar(15, 10, 20)!;
    expect(inside.status).toBe('inside');
    expect(inside.marker).toBeCloseTo(50, 5);

    const above = rangeBar(40, 10, 20)!;
    expect(above.status).toBe('above');
    expect(above.marker).toBe(100);
    expect(above.bandStart + above.bandWidth).toBeLessThan(100);

    expect(rangeBar(5, 10, 20)!.status).toBe('below');
  });

  it('maps fat classification to badge appearance from the enum', () => {
    expect(fatBadgeAppearance('NORMAL')).toBe('positive');
    expect(fatBadgeAppearance('LOW')).toBe('warning');
    expect(fatBadgeAppearance('OBESE_CLASS_II')).toBe('negative');
    expect(fatBadgeAppearance(null)).toBe('neutral');
  });

  it('orders segments anatomically and flags the limb pair fat alert', () => {
    const seg = (segment: 'TRUNK' | 'LEFT_ARM' | 'RIGHT_ARM') => ({
      segment, localizedSegmentName: segment, fatPct: 20, totalMassKg: 3, fatMassKg: 0.6, leanMassKg: 2.4,
    });
    const r = report({
      segmentalAnalysis: { LEFT_ARM: seg('LEFT_ARM'), TRUNK: { ...seg('TRUNK'), totalMassSource: 'ESTIMATED' }, RIGHT_ARM: seg('RIGHT_ARM') },
      symmetry: {
        upperLimbs: { extremityType: 'Brazos', fatPctAlert: true, leanMassComparable: false, leanMassAlert: false, asymmetricAlert: true, localizedObservation: '' },
        thresholdPct: 10, fatPctThresholdPoints: 3, hasAnyAsymmetryAlert: true,
      },
    });
    const rows = segmentRows(r);
    expect(rows.map((row) => row.segment)).toEqual(['TRUNK', 'RIGHT_ARM', 'LEFT_ARM']);
    expect(rows[0].pairAlert).toBeFalse();
    expect(rows[0].estimatedMass).toBeTrue();
    expect(rows[1].pairAlert).toBeTrue();
    expect(symmetryPairs(r).length).toBe(1);
  });
});
