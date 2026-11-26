import { formatInstant, formatLocalDate } from './date';

describe('formatLocalDate', () => {
  it('pinta el mismo día que indica la fecha, sin desplazarse por la zona horaria', () => {
    expect(formatLocalDate('2026-11-27')).toBe(formatInstant(new Date(2026, 10, 27).toISOString()));
    expect(formatLocalDate('2026-11-27')).toContain('27');
  });

  it('sin fecha devuelve el guion', () => {
    expect(formatLocalDate(null)).toBe('—');
  });
});
