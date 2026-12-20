import { currentDateLocale, formatInstant, formatInstantShort, formatLocalDate, localeFor } from './date';

describe('formatLocalDate', () => {
  it('pinta el mismo día que indica la fecha, sin desplazarse por la zona horaria', () => {
    expect(formatLocalDate('2026-11-27')).toBe(formatInstant(new Date(2026, 10, 27).toISOString()));
    expect(formatLocalDate('2026-11-27')).toContain('27');
  });

  it('sin fecha devuelve el guion', () => {
    expect(formatLocalDate(null)).toBe('—');
  });
});

describe('formatInstantShort', () => {
  it('usa el formato único de la app: día, mes abreviado, año y hora de 24 h', () => {
    const local = new Date(2026, 11, 4, 21, 26);
    const text = formatInstantShort(local.toISOString());
    expect(text).toMatch(/^4 \S+ 2026/);
    expect(text).toContain('21:26');
    expect(text).not.toMatch(/p\. ?m\./);
  });

  it('sin fecha, una raya', () => {
    expect(formatInstantShort(null)).toBe('—');
  });
});

describe('date locale', () => {
  const original = document.documentElement.lang;
  afterEach(() => (document.documentElement.lang = original));

  it('maps the interface language to es-ES or en-GB, never es-AR', () => {
    expect(localeFor('es')).toBe('es-ES');
    expect(localeFor('en')).toBe('en-GB');
    expect(localeFor(undefined)).toBe('es-ES');
  });

  it('follows the document language', () => {
    document.documentElement.lang = 'en';
    expect(currentDateLocale()).toBe('en-GB');
    expect(formatInstant(new Date(2026, 10, 27).toISOString())).toBe('27 Nov 2026');

    document.documentElement.lang = 'es';
    expect(currentDateLocale()).toBe('es-ES');
    expect(formatInstant(new Date(2026, 10, 27).toISOString())).toBe('27 nov 2026');
  });
});
