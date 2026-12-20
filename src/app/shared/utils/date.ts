/**
 * Locale de las fechas según el idioma de la interfaz: `es-ES` en español y
 * `en-GB` en inglés. Nunca `es-AR`.
 */
export function localeFor(lang: string | null | undefined): string {
  return lang?.startsWith('en') ? 'en-GB' : 'es-ES';
}

/** Locale del idioma activo. `AppLangService` mantiene `<html lang>` al día. */
export function currentDateLocale(): string {
  return localeFor(typeof document === 'undefined' ? null : document.documentElement.lang);
}

export function formatInstant(isoString: string | null | undefined, options?: Intl.DateTimeFormatOptions): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  return date.toLocaleDateString(currentDateLocale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options
  });
}

export function formatInstantWithTime(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  const date = new Date(isoString);
  return date.toLocaleDateString(currentDateLocale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

/**
 * Fecha y hora para tablas densas: `4 dic 2026, 21:26`. Es el formato único de
 * fecha con hora de la app; 24 h y sin «p. m.», que partía la celda.
 */
export function formatInstantShort(isoString: string | null | undefined): string {
  if (!isoString) return '—';
  return new Date(isoString).toLocaleString(currentDateLocale(), {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatDateInput(isoString: string | null | undefined): Date | undefined {
  if (!isoString) return undefined;
  const d = new Date(isoString);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function nowUtcIso(): string {
  return new Date().toISOString();
}

export function isPastInstant(isoString: string | null | undefined): boolean {
  if (!isoString) return false;
  const time = new Date(isoString).getTime();
  return !Number.isNaN(time) && time < Date.now();
}

export function toLocalISOString(date: Date): string {
  const tzOffset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - tzOffset).toISOString().slice(0, 16);
}

/**
 * Formatea una fecha sin hora (`YYYY-MM-DD`, un `LocalDate` del backend) igual que
 * {@link formatInstant}. Se construye en hora local: `new Date('2026-11-27')` es medianoche UTC
 * y al oeste de Greenwich se pintaría el día anterior.
 */
export function formatLocalDate(date: string | null | undefined): string {
  if (!date) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return formatInstant(date);
  const [, year, month, day] = match;
  return formatInstant(new Date(Number(year), Number(month) - 1, Number(day)).toISOString());
}
