import { keepOriginalInstant } from './measurement-form.dialog';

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
