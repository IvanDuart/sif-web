import { isLargeChange, keepOriginalInstant } from './measurement-form.dialog';

describe('keepOriginalInstant', () => {
  const original = '2026-11-25T16:04:53.123Z';

  it('devuelve el instante original si no se ha tocado la fecha ni la hora', () => {
    const picked = new Date(original);
    picked.setSeconds(0, 0);
    expect(keepOriginalInstant(original, picked)).toBe(original);
  });

  it('usa la hora elegida si se ha cambiado el minuto', () => {
    const picked = new Date(original);
    picked.setMinutes(picked.getMinutes() + 1, 0, 0);
    expect(keepOriginalInstant(original, picked)).toBeNull();
  });

  it('una medición nueva no tiene instante original', () => {
    expect(keepOriginalInstant(null, new Date())).toBeNull();
    expect(keepOriginalInstant('no es una fecha', new Date())).toBeNull();
  });
});

describe('isLargeChange', () => {
  it('avisa de un error de tecleo en kilos (1150 en lugar de 115,0)', () => {
    expect(isLargeChange('weightKg', 115, 1150)).toBeTrue();
  });

  it('no avisa de la evolución normal entre visitas', () => {
    expect(isLargeChange('weightKg', 115, 112)).toBeFalse();
    expect(isLargeChange('waistCm', 90, 95)).toBeFalse();
  });

  it('en porcentajes mide puntos, no proporción', () => {
    expect(isLargeChange('bodyFatPct', 20, 24)).toBeFalse();
    expect(isLargeChange('bodyFatPct', 20, 26)).toBeTrue();
  });

  it('la grasa visceral va por niveles', () => {
    expect(isLargeChange('visceralFatLevel', 8, 11)).toBeFalse();
    expect(isLargeChange('visceralFatLevel', 8, 12)).toBeTrue();
  });
});
