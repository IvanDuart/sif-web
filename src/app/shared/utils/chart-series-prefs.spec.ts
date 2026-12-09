import {
  CHART_SERIES_PREFS_KEY,
  isSeriesVisible,
  loadVisibleSeries,
  saveVisibleSeries,
} from './chart-series-prefs';

describe('chart-series-prefs', () => {
  beforeEach(() => localStorage.removeItem(CHART_SERIES_PREFS_KEY));
  afterEach(() => localStorage.removeItem(CHART_SERIES_PREFS_KEY));

  it('sin preferencia guardada sólo enciende la serie principal', () => {
    expect(loadVisibleSeries('composition')).toBeNull();
    expect(isSeriesVisible('composition', 'weightKg', 'weightKg')).toBeTrue();
    expect(isSeriesVisible('composition', 'bmi', 'weightKg')).toBeFalse();
  });

  it('recuerda la elección por tipo de gráfica', () => {
    saveVisibleSeries('composition', ['weightKg', 'bmi', 'bodyFatPct'], ['bmi', 'bodyFatPct'], ['weightKg']);

    expect(isSeriesVisible('composition', 'weightKg', 'weightKg')).toBeFalse();
    expect(isSeriesVisible('composition', 'bmi', 'weightKg')).toBeTrue();
    expect(isSeriesVisible('composition', 'bodyFatPct', 'weightKg')).toBeTrue();
    expect(loadVisibleSeries('anthropometry')).toBeNull();
  });

  it('conserva el estado de las series que no se pintaron', () => {
    saveVisibleSeries('composition', ['weightKg', 'bodyWaterPct'], ['bodyWaterPct'], ['weightKg']);
    // Otro paciente sin datos de agua: sólo se pintan peso e IMC.
    saveVisibleSeries('composition', ['weightKg', 'bmi'], ['bmi'], ['weightKg']);

    expect(loadVisibleSeries('composition')?.sort()).toEqual(['bmi', 'bodyWaterPct']);
  });

  it('ignora un valor corrupto', () => {
    localStorage.setItem(CHART_SERIES_PREFS_KEY, '{no json');
    expect(loadVisibleSeries('composition')).toBeNull();
  });
});
