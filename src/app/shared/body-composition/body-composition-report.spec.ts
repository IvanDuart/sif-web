import {
  BodyCompositionReport,
  BodyMeasurementDto,
  LateralSymmetryResult,
  SegmentalResult,
} from '../../core/api/models/body-measurement.model';
import { bodyCompositionReportView, BodyCompositionReportInput } from './body-composition-report';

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

function measurement(id: string, measuredAt: string, withReport: BodyCompositionReport | null, extra: Partial<BodyMeasurementDto> = {}): BodyMeasurementDto {
  return { id, measuredAt, bodyCompositionReport: withReport, ...extra } as BodyMeasurementDto;
}

function view(input: Partial<BodyCompositionReportInput> & { report?: BodyCompositionReport; extra?: Partial<BodyMeasurementDto> }) {
  const measurements = input.measurements ?? [measurement('m1', '2026-11-01T10:00:00Z', input.report ?? report(), input.extra)];
  return bodyCompositionReportView({ ...input, measurements })!;
}

function segment(id: SegmentalResult['segment'], overrides: Partial<SegmentalResult> = {}): SegmentalResult {
  return { segment: id, localizedSegmentName: id, fatPct: 20, totalMassKg: 3, fatMassKg: 0.6, leanMassKg: 2.4, ...overrides };
}

function pair(overrides: Partial<LateralSymmetryResult> = {}): LateralSymmetryResult {
  return {
    extremityType: 'Brazos',
    fatPctAlert: false,
    leanMassComparable: true,
    leanMassAlert: false,
    asymmetricAlert: false,
    localizedObservation: '',
    ...overrides,
  };
}

describe('bodyCompositionReportView', () => {
  describe('which report it reads', () => {
    it('takes the most recent measurement that has a report, by date and not by position', () => {
      const result = bodyCompositionReportView({
        measurements: [
          measurement('old', '2024-01-01T00:00:00Z', report()),
          measurement('patient-entry', '2026-01-01T00:00:00Z', null),
          measurement('latest', '2025-01-01T00:00:00Z', report()),
        ],
      });
      expect(result?.measurement?.id).toBe('latest');
      expect(result?.measuredAt).toBe('2025-01-01T00:00:00Z');
    });

    it('falls back to the profile snapshot only when no measurement has a report', () => {
      const snapshot = report({ calculatedAt: '2023-05-05T00:00:00Z' });
      const result = bodyCompositionReportView({ measurements: [null, measurement('m', '2026-01-01T00:00:00Z', null)], snapshot });
      expect(result?.report).toBe(snapshot);
      expect(result?.measurement).toBeNull();
      expect(result?.measuredAt).toBe('2023-05-05T00:00:00Z');
    });

    it('is null when there is nothing to show', () => {
      expect(bodyCompositionReportView({ measurements: [] })).toBeNull();
    });
  });

  describe('derived values', () => {
    it('derives body fat % from fat mass over weight when the scale did not send it', () => {
      expect(view({ extra: { bodyFatPct: null } }).bodyFatPct).toBe(25);
      expect(view({ extra: { bodyFatPct: 23.4 } }).bodyFatPct).toBe(23.4);
    });

    it('prefers the measured water % and otherwise uses water kg over weight', () => {
      expect(view({ extra: { bodyWaterPct: 55 } }).waterPct).toBe(55);
      expect(view({ extra: { bodyWaterPct: null } }).waterPct).toBe(50);
    });

    it('derives muscle kg from the percentage of the same measurement', () => {
      expect(view({ extra: { muscleMassPct: 40 } }).muscleKg).toBe(24);
      expect(view({ extra: { muscleMassPct: null } }).muscleKg).toBeNull();
    });

    it('flags values carried forward from an earlier measurement', () => {
      expect(view({}).carriedForward).toBeFalse();
      const r = report();
      r.global.visceralFatSource = 'CARRIED_FORWARD';
      expect(view({ report: r }).carriedForward).toBeTrue();
    });
  });

  describe('classification', () => {
    it('maps the body fat classification enum to one badge for both screens', () => {
      const badge = (c: BodyCompositionReport['global']['bodyFatClassification']) => {
        const r = report();
        r.global.bodyFatClassification = c;
        return view({ report: r }).bodyFatBadge;
      };
      expect(badge('NORMAL')).toBe('positive');
      expect(badge('LOW')).toBe('warning');
      expect(badge('OVERWEIGHT')).toBe('warning');
      expect(badge('OBESE_CLASS_I')).toBe('negative');
      expect(badge(null)).toBe('neutral');
    });

    it('maps the BMI classification', () => {
      const badge = (c: BodyCompositionReport['global']['bmiClassification']) => {
        const r = report();
        r.global.bmiClassification = c;
        return view({ report: r }).bmiBadge;
      };
      expect(badge('NORMAL')).toBe('positive');
      expect(badge('UNDERWEIGHT')).toBe('info');
      expect(badge('OVERWEIGHT')).toBe('warning');
      expect(badge('OBESITY_CLASS_I')).toBe('negative');
    });
  });

  describe('reference ranges', () => {
    const ranges = {
      normalWeightMinKg: 50, normalWeightMaxKg: 65,
      fatMassPctMin: 21, fatMassPctMax: 33,
      fatFreeMassMinKg: 40, fatFreeMassMaxKg: 44,
      waterMassMinKg: 27, waterMassMaxKg: 36,
      boneMassMinKg: 2, boneMassMaxKg: 3,
    };

    it('places each value on its own stretched scale', () => {
      const rows = view({ report: report({ referenceRanges: ranges }), extra: { bodyFatPct: null, bodyWaterPct: null } }).ranges;
      expect(rows.map((row) => row.labelKey)).toEqual(['body_report.weight', 'body_report.body_fat', 'body_report.lean_mass', 'body_report.water']);
      const lean = rows.find((row) => row.labelKey === 'body_report.lean_mass')!;
      expect(lean.bar.status).toBe('above');
      expect(lean.bar.marker).toBeGreaterThan(lean.bar.bandStart + lean.bar.bandWidth);
      expect(lean.bar.marker).toBeLessThan(100);
      const water = rows.find((row) => row.labelKey === 'body_report.water')!;
      expect(water.min).toBeCloseTo(45, 5);
      expect(water.bar.status).toBe('inside');
    });

    it('gives the staff grid the same classification, with lean mass above range as information', () => {
      const cells = view({ report: report({ referenceRanges: ranges }), extra: { bodyFatPct: null, muscleMassPct: 40 } }).cells;
      const lean = cells.find((cell) => cell.id === 'lean_mass')!;
      expect(lean.status).toBe('above');
      expect(lean.badgeAppearance).toBe('info');
      expect(lean.tone).toBe('info');

      const fat = cells.find((cell) => cell.id === 'body_fat')!;
      expect(fat.value).toBe(25);
      expect(fat.status).toBe('inside');

      const muscle = cells.find((cell) => cell.id === 'muscle_mass')!;
      expect(muscle.bar).toBeNull();
      expect(muscle.classificationKey).toBe('measurements.source_scale');
      expect(muscle.secondary).toEqual({ key: 'measurements.approx_kg', params: { value: '24.0' } });
    });

    it('leaves a cell unclassified when there is no value', () => {
      const r = report();
      r.global.visceralFatLevel = null;
      const visceral = view({ report: r }).cells.find((cell) => cell.id === 'visceral_fat')!;
      expect(visceral.bar).toBeNull();
      expect(visceral.status).toBe('unknown');
      expect(visceral.badgeAppearance).toBe('neutral');
    });
  });

  describe('segmental analysis and symmetry', () => {
    const symmetric = (upper: Partial<LateralSymmetryResult>) =>
      report({
        segmentalAnalysis: {
          LEFT_ARM: segment('LEFT_ARM'),
          TRUNK: segment('TRUNK', { totalMassSource: 'ESTIMATED', leanMassKg: 24 }),
          RIGHT_ARM: segment('RIGHT_ARM'),
        },
        symmetry: { upperLimbs: pair(upper), thresholdPct: 10, fatPctThresholdPoints: 3, hasAnyAsymmetryAlert: true },
      });

    it('orders zones anatomically and marks the pair alert on both limbs', () => {
      const segments = view({ report: symmetric({ asymmetricAlert: true, leanMassAlert: true, leanMassDiffPct: 12.34 }) }).segments;
      expect(segments.map((s) => s.segment)).toEqual(['TRUNK', 'RIGHT_ARM', 'LEFT_ARM']);
      expect(segments[0].hasPair).toBeFalse();
      expect(segments[0].tone).toBe('none');
      expect(segments[0].estimatedMass).toBeTrue();
      expect(segments[1].alert).toBeTrue();
      expect(segments[1].tone).toBe('err');
      expect(segments[1].status).toEqual({ key: 'measurements.asymmetry_pct', value: 12.3 });
    });

    it('alerts on a lean mass asymmetry even when fat is symmetric', () => {
      const segments = view({ report: symmetric({ fatPctAlert: false, leanMassAlert: true, asymmetricAlert: true, leanMassDiffPct: 15 }) }).segments;
      expect(segments[1].alert).toBeTrue();
    });

    it('keeps a fat asymmetry visible when looking at lean mass that is not comparable', () => {
      const r = symmetric({ fatPctAlert: true, asymmetricAlert: true, fatPctDiffPoints: 6.04, leanMassComparable: false });
      const lean = view({ report: r, segmentalMode: 'lean' }).segments[1];
      expect(lean.status).toEqual({ key: 'measurements.lean_not_comparable_fat_alert', value: 6 });
      const fat = view({ report: r, segmentalMode: 'fat' }).segments[1];
      expect(fat.status).toEqual({ key: 'measurements.asymmetry_points', value: 6 });
      expect(fat.barPct).toBeNull();
      expect(fat.primaryText).toBe('20.0 %');
    });

    it('scales the lean bars against the largest zone', () => {
      const segments = view({ report: symmetric({}) }).segments;
      expect(segments[0].barPct).toBe(100);
      expect(segments[1].barPct).toBe(10);
    });

    it('reports both axes per pair and explains the missing pair', () => {
      const result = view({ report: symmetric({ fatPctDiffPoints: 1, rightFatPct: 20, leftFatPct: 21, leanMassDiffPct: 2, rightLeanMassKg: 2.4, leftLeanMassKg: 2.3 }) });
      expect(result.pairs.length).toBe(1);
      expect(result.pairs[0].showFat).toBeTrue();
      expect(result.pairs[0].showLean).toBeTrue();
      expect(result.notes.map((note) => note.key)).toEqual([
        'measurements.seg_fat_ok_arms',
        'measurements.seg_lean_ok_arms',
        'measurements.seg_pair_unavailable_legs',
      ]);
    });
  });
});
