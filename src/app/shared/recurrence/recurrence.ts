import {
  DAYS_OF_WEEK,
  DayOfWeek,
  RecurrenceDto,
  RecurrenceMonthlyMode,
  RecurrenceRequest,
} from '../../core/api/models/recurrence.model';

/**
 * Lógica pura de la regla de repetición: opciones que dependen de la fecha de
 * inicio, validación, limpieza antes de enviarla y resumen legible.
 *
 * Las fechas se interpretan en la hora local del navegador, que es la que ve
 * el profesional en el formulario. El backend las calcula en la zona del
 * centro: si ambas coinciden (lo normal) las opciones son las mismas.
 */

/** Para qué es la serie: las citas siempre terminan y como mucho son 52. */
export type RecurrenceKind = 'appointment' | 'note';

/** Máximo de citas de una serie (por el límite de citas activas por paciente). */
export const MAX_APPOINTMENT_OCCURRENCES = 52;
/** Máximo de `count` que admite el backend para cualquier serie. */
export const MAX_RECURRENCE_COUNT = 999;
/** El backend valida `count >= 2` (`@Min(2)` en `RecurrenceRequest`). */
export const MIN_RECURRENCE_COUNT = 2;
export const MAX_RECURRENCE_INTERVAL = 99;

/** Traductor con la forma de `TranslocoService.translate`. */
export type Translate = (key: string, params?: Record<string, unknown>) => string;

const JS_DAY_TO_DOW: readonly DayOfWeek[] = [
  'SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY',
];

export const WORKDAYS: readonly DayOfWeek[] = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'];

export function dayOfWeekOf(date: Date): DayOfWeek {
  return JS_DAY_TO_DOW[date.getDay()];
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Posición del día de la semana en el mes: el 1-7 es el 1.º, el 8-14 el 2.º… el 29-31 el 5.º. */
export function weekdayPosition(date: Date): number {
  return Math.ceil(date.getDate() / 7);
}

/** `true` si no hay otro día igual de la semana después en el mes (cae en los últimos 7 días). */
export function isLastWeekdayOfMonth(date: Date): boolean {
  return date.getDate() + 7 > daysInMonth(date.getFullYear(), date.getMonth());
}

export interface MonthlyOption {
  mode: RecurrenceMonthlyMode;
  /** Día del mes de la fecha de inicio. */
  day: number;
  /** Posición (1-5) del día de la semana. */
  position: number;
  weekday: DayOfWeek;
}

/**
 * Opciones mensuales calculadas desde la fecha de inicio, como Google Calendar:
 * «el día 1», «el primer lunes» y, solo si cae en los últimos 7 días del mes,
 * «el último viernes».
 */
export function monthlyOptions(start: Date): MonthlyOption[] {
  const base = { day: start.getDate(), position: weekdayPosition(start), weekday: dayOfWeekOf(start) };
  const options: MonthlyOption[] = [
    { mode: 'DAY_OF_MONTH', ...base },
    { mode: 'WEEKDAY_POSITION', ...base },
  ];
  if (isLastWeekdayOfMonth(start)) options.push({ mode: 'LAST_WEEKDAY', ...base });
  return options;
}

/** `YYYY-MM-DD` de la fecha local. */
export function toIsoDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(date.getFullYear()).padStart(4, '0')}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Medianoche local de un `YYYY-MM-DD`. */
export function fromIsoDate(value: string): Date {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

/** Regla por defecto al marcar «Repetir»: cada semana el mismo día. */
export function defaultRecurrence(kind: RecurrenceKind): RecurrenceRequest {
  return kind === 'appointment'
    ? { frequency: 'WEEKLY', interval: 1, byDays: [], monthlyBy: null, endType: 'COUNT', until: null, count: 4 }
    : { frequency: 'WEEKLY', interval: 1, byDays: [], monthlyBy: null, endType: 'NEVER', until: null, count: 8 };
}

/** Pasa la regla de una respuesta a la forma editable. */
export function recurrenceFromDto(dto: RecurrenceDto): RecurrenceRequest {
  return {
    frequency: dto.frequency,
    interval: dto.interval,
    byDays: [...(dto.byDays ?? [])],
    monthlyBy: dto.monthlyBy ?? null,
    endType: dto.endType,
    until: dto.until ?? null,
    count: dto.count ?? null,
  };
}

/** Días de la semana efectivos de una semanal: los elegidos más el de la fecha de inicio, de lunes a domingo. */
export function effectiveWeekDays(rule: RecurrenceRequest, start: Date): DayOfWeek[] {
  const set = new Set<DayOfWeek>(rule.byDays ?? []);
  set.add(dayOfWeekOf(start));
  return DAYS_OF_WEEK.filter(d => set.has(d));
}

/**
 * Ajusta la regla a una nueva fecha de inicio: «el último viernes» deja de
 * tener sentido si la fecha ya no cae en la última semana del mes.
 */
export function adaptToStart(rule: RecurrenceRequest, start: Date): RecurrenceRequest {
  if (rule.frequency === 'MONTHLY' && rule.monthlyBy === 'LAST_WEEKDAY' && !isLastWeekdayOfMonth(start)) {
    return { ...rule, monthlyBy: 'DAY_OF_MONTH' };
  }
  return rule;
}

/**
 * Clave i18n del motivo por el que la regla no vale, o `null`. Comprueba lo
 * mismo que el backend para no gastar una petición en un `400`; lo que depende
 * del calendario (más de 52 citas con fin en fecha) lo dice el backend.
 */
export function validateRecurrence(rule: RecurrenceRequest, start: Date, kind: RecurrenceKind): string | null {
  if (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > MAX_RECURRENCE_INTERVAL) {
    return 'recurrence.invalid_interval';
  }
  if (rule.endType === 'NEVER' && kind === 'appointment') return 'recurrence.end_required';
  if (rule.endType === 'UNTIL') {
    if (!rule.until) return 'recurrence.invalid_until';
    if (rule.until < toIsoDate(start)) return 'recurrence.invalid_until';
  }
  if (rule.endType === 'COUNT') {
    const max = kind === 'appointment' ? MAX_APPOINTMENT_OCCURRENCES : MAX_RECURRENCE_COUNT;
    const count = rule.count;
    if (count == null || !Number.isInteger(count) || count < MIN_RECURRENCE_COUNT || count > max) {
      return kind === 'appointment' ? 'recurrence.invalid_count_appointment' : 'recurrence.invalid_count';
    }
  }
  return null;
}

/** Regla lista para enviar: solo los campos que aplican a su frecuencia y a su fin. */
export function toRecurrenceRequest(rule: RecurrenceRequest, start: Date): RecurrenceRequest {
  const adapted = adaptToStart(rule, start);
  return {
    frequency: adapted.frequency,
    interval: adapted.interval,
    byDays: adapted.frequency === 'WEEKLY' ? effectiveWeekDays(adapted, start) : null,
    monthlyBy: adapted.frequency === 'MONTHLY' ? (adapted.monthlyBy ?? 'DAY_OF_MONTH') : null,
    endType: adapted.endType,
    until: adapted.endType === 'UNTIL' ? adapted.until ?? null : null,
    count: adapted.endType === 'COUNT' ? adapted.count ?? null : null,
  };
}

/**
 * Repeticiones que quedan al editar «esta y las siguientes» de una serie con
 * fin `COUNT`: el total menos las que ya ocurrieron antes de la fecha
 * elegida. Nunca baja del mínimo que admite el backend.
 */
export function remainingCount(total: number, startsBefore: number): number {
  return Math.max(MIN_RECURRENCE_COUNT, total - startsBefore);
}

function weekdayName(day: DayOfWeek, locale: string): string {
  // 2024-01-01 fue lunes: se suma el índice para obtener el nombre local.
  const date = new Date(2024, 0, 1 + DAYS_OF_WEEK.indexOf(day));
  return date.toLocaleDateString(locale, { weekday: 'long' });
}

function joinList(items: string[], locale: string): string {
  if (items.length <= 1) return items[0] ?? '';
  return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
}

/** Texto de la opción mensual: «el día 1», «el primer lunes», «el último viernes». */
export function describeMonthlyOption(option: MonthlyOption, translate: Translate, locale: string): string {
  const weekday = weekdayName(option.weekday, locale);
  switch (option.mode) {
    case 'WEEKDAY_POSITION':
      return translate('recurrence.on_position', {
        ordinal: translate(`recurrence.ordinal_${option.position}`),
        weekday,
      });
    case 'LAST_WEEKDAY':
      return translate('recurrence.on_last', { weekday });
    default:
      return translate('recurrence.on_day', { day: option.day });
  }
}

/**
 * Resumen legible de la regla, como Google Calendar: «Cada mes el primer
 * lunes, sin fin», «Cada día laborable (lunes a viernes), 10 veces».
 */
export function describeRecurrence(
  rule: RecurrenceRequest,
  start: Date,
  translate: Translate,
  locale: string
): string {
  const n = rule.interval;
  const plural = n === 1 ? 'one' : 'many';
  let text: string;

  switch (rule.frequency) {
    case 'DAILY':
      text = translate(`recurrence.summary_daily_${plural}`, { n });
      break;
    case 'WEEKLY': {
      const days = effectiveWeekDays(rule, start);
      if (n === 1 && days.length === WORKDAYS.length && WORKDAYS.every(d => days.includes(d))) {
        text = translate('recurrence.summary_workdays');
      } else {
        const names = joinList(days.map(d => weekdayName(d, locale)), locale);
        text = translate(`recurrence.summary_weekly_${plural}`, { n, days: names });
      }
      break;
    }
    case 'MONTHLY': {
      const mode = adaptToStart(rule, start).monthlyBy ?? 'DAY_OF_MONTH';
      const option = monthlyOptions(start).find(o => o.mode === mode) ?? monthlyOptions(start)[0];
      text = translate(`recurrence.summary_monthly_${plural}`, {
        n,
        on: describeMonthlyOption(option, translate, locale),
      });
      break;
    }
    case 'YEARLY':
      text = translate(`recurrence.summary_yearly_${plural}`, {
        n,
        date: start.toLocaleDateString(locale, { day: 'numeric', month: 'long' }),
      });
      break;
  }

  let end: string;
  switch (rule.endType) {
    case 'UNTIL':
      end = translate('recurrence.summary_end_until', {
        date: rule.until
          ? fromIsoDate(rule.until).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })
          : '—',
      });
      break;
    case 'COUNT':
      end = translate('recurrence.summary_end_count', { n: rule.count ?? 0 });
      break;
    default:
      end = translate('recurrence.summary_end_never');
  }

  return translate('recurrence.summary', { rule: text, end });
}
