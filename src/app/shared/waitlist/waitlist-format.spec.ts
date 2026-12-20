import { formatDateRange, formatDays, formatTimeRange, localToIso, shortTime } from './waitlist-format';

const t = (key: string, params?: Record<string, unknown>) =>
  params ? `${key}(${Object.values(params).join(',')})` : key;

describe('waitlist-format', () => {
  it('ordena los días de lunes a domingo', () => {
    expect(formatDays(['FRIDAY', 'MONDAY'], t)).toBe('waitlist.day_short_monday, waitlist.day_short_friday');
  });

  it('sin días o con todos dice «cualquier día»', () => {
    expect(formatDays([], t)).toBe('waitlist.any_day');
    expect(formatDays(null, t)).toBe('waitlist.any_day');
    expect(formatDays(['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'], t))
      .toBe('waitlist.any_day');
  });

  it('formatea la franja con los segundos recortados', () => {
    expect(shortTime('09:00:00')).toBe('09:00');
    expect(formatTimeRange('09:00:00', '14:00:00', t)).toBe('09:00–14:00');
    expect(formatTimeRange('09:00:00', null, t)).toBe('waitlist.time_from(09:00)');
    expect(formatTimeRange(null, '14:00', t)).toBe('waitlist.time_until(14:00)');
    expect(formatTimeRange(null, null, t)).toBe('waitlist.any_time');
  });

  it('sin fechas no añade nada', () => {
    expect(formatDateRange(null, null, t, 'es-ES')).toBe('');
  });

  it('convierte fecha y hora locales a ISO', () => {
    const iso = localToIso('2027-03-03', '10:00');
    expect(iso).toBe(new Date(2027, 2, 3, 10, 0).toISOString());
    expect(localToIso('', '10:00')).toBeNull();
  });
});
