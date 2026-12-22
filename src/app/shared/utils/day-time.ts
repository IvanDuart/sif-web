import { TuiDay, TuiTime } from '@taiga-ui/cdk';

/** Valor de `tuiInputDateTime`: fecha y, si ya se ha tecleado, hora. */
export type DayTime = readonly [TuiDay, TuiTime | null];

/** Instante ISO → fecha y hora locales para `tuiInputDateTime`. */
export function isoToDayTime(iso: string): [TuiDay, TuiTime] {
  const d = new Date(iso);
  return [TuiDay.fromLocalNativeDate(d), new TuiTime(d.getHours(), d.getMinutes())];
}

/**
 * Fecha y hora locales → `YYYY-MM-DDTHH:mm` (lo que daba `<input type="datetime-local">`),
 * o vacío mientras falte la hora.
 */
export function dayTimeToLocalInput(value: DayTime | null | undefined): string {
  if (!value?.[0] || !value[1]) return '';
  const [day, time] = value;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.year}-${pad(day.month + 1)}-${pad(day.day)}T${pad(time.hours)}:${pad(time.minutes)}`;
}
