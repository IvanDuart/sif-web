import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import { DAYS_OF_WEEK, DayOfWeek, WaitlistEntryDto } from '../../core/api/models/waitlist.model';

/**
 * Textos de las preferencias de una entrada de lista de espera. Funciones puras:
 * reciben `translate` para poder probarlas sin Transloco.
 */

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** `HH:mm:ss` o `HH:mm` → `HH:mm`. */
export function shortTime(value: string | null | undefined): string {
  return value ? value.slice(0, 5) : '';
}

/** Días ordenados de lunes a domingo, en forma corta («lun, mié»). Vacío = «Cualquier día». */
export function formatDays(days: readonly DayOfWeek[] | null | undefined, t: Translate): string {
  if (!days || days.length === 0 || days.length === 7) return t('waitlist.any_day');
  return DAYS_OF_WEEK.filter(d => days.includes(d))
    .map(d => t(`waitlist.day_short_${d.toLowerCase()}`))
    .join(', ');
}

/** Franja horaria: «09:00–14:00», «desde 09:00», «hasta 14:00» o «Cualquier hora». */
export function formatTimeRange(from: string | null | undefined, to: string | null | undefined, t: Translate): string {
  const f = shortTime(from);
  const e = shortTime(to);
  if (f && e) return `${f}–${e}`;
  if (f) return t('waitlist.time_from', { time: f });
  if (e) return t('waitlist.time_until', { time: e });
  return t('waitlist.any_time');
}

/** Rango de fechas en el formato local, o vacío si no hay ninguno. */
export function formatDateRange(
  from: string | null | undefined,
  until: string | null | undefined,
  t: Translate,
  locale: string
): string {
  const fmt = (iso: string) =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  if (from && until) return t('waitlist.dates_between', { from: fmt(from), until: fmt(until) });
  if (from) return t('waitlist.dates_from', { from: fmt(from) });
  if (until) return t('waitlist.dates_until', { until: fmt(until) });
  return '';
}

/** Resumen de una línea de las preferencias de una entrada. */
export function summarizeEntry(entry: WaitlistEntryDto, t: Translate, locale: string): string {
  return [
    formatDays(entry.preferredDays, t),
    formatTimeRange(entry.preferredTimeFrom, entry.preferredTimeTo, t),
    formatDateRange(entry.availableFrom, entry.availableUntil, t, locale),
  ].filter(Boolean).join(' · ');
}

/** `Date` local → `YYYY-MM-DD` para un `<input type="date">`. */
export function toDateInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Fecha (`YYYY-MM-DD`) y hora (`HH:mm`) locales → ISO UTC. `null` si falta algo. */
export function localToIso(date: string, time: string): string | null {
  if (!date || !time) return null;
  const value = new Date(`${date}T${time}:00`);
  return Number.isNaN(value.getTime()) ? null : value.toISOString();
}

/** `YYYY-MM-DD` → `TuiDay` para `tuiInputDate`. `null` si está vacío o no es válida. */
export function parseDay(value: string | null | undefined): TuiDay | null {
  if (!value) return null;
  try {
    return TuiDay.jsonParse(value.slice(0, 10));
  } catch {
    return null;
  }
}

/** `TuiDay` → `YYYY-MM-DD`, o vacío. */
export function dayToIso(day: TuiDay | null | undefined): string {
  return day ? day.toJSON() : '';
}

/** `HH:mm[:ss]` → `TuiTime` para `tuiInputTime`. `null` si está vacío o no es válida. */
export function parseTime(value: string | null | undefined): TuiTime | null {
  const short = shortTime(value);
  if (!short) return null;
  try {
    return TuiTime.fromString(short);
  } catch {
    return null;
  }
}

/** `TuiTime` → `HH:mm`, o vacío. */
export function timeToString(time: TuiTime | null | undefined): string {
  return time ? time.toString('HH:MM') : '';
}
