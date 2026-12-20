/**
 * Regla de repetición de una serie (citas, recordatorios y bloqueos), al estilo
 * de Google Calendar / Outlook. Las fechas salen siempre de la primera
 * (`startTime` de la petición), en la zona del centro y a la misma hora local.
 *
 * Ver `API_CONTRACT.md` del backend (§37 de `doc/breaking-changes.md`).
 */
export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/**
 * Solo en `MONTHLY`:
 * - `DAY_OF_MONTH`: el mismo día del mes (31 → último día en los meses cortos).
 * - `WEEKDAY_POSITION`: la misma posición del día de la semana (`ceil(día/7)`);
 *   los meses sin un 5.º día se saltan.
 * - `LAST_WEEKDAY`: el último de ese día de la semana del mes.
 */
export type RecurrenceMonthlyMode = 'DAY_OF_MONTH' | 'WEEKDAY_POSITION' | 'LAST_WEEKDAY';

export type RecurrenceEndType = 'NEVER' | 'UNTIL' | 'COUNT';

export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';

/** Lunes primero, como la semana de la regla en el backend. */
export const DAYS_OF_WEEK: readonly DayOfWeek[] = [
  'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY',
];

export interface RecurrenceRequest {
  frequency: RecurrenceFrequency;
  /** 1-99: cada N días/semanas/meses/años. */
  interval: number;
  /** Solo `WEEKLY`; el día de la primera fecha se incluye siempre. */
  byDays?: DayOfWeek[] | null;
  /** Solo `MONTHLY`; `null` = `DAY_OF_MONTH`. */
  monthlyBy?: RecurrenceMonthlyMode | null;
  endType: RecurrenceEndType;
  /** `YYYY-MM-DD`, fin `UNTIL`: último día posible, incluido. */
  until?: string | null;
  /** Fin `COUNT`: repeticiones totales contando la primera (citas: 2-52). */
  count?: number | null;
}

/** Misma forma que la petición; `byDays` llega vacío si no aplica. */
export interface RecurrenceDto {
  frequency: RecurrenceFrequency;
  interval: number;
  byDays: DayOfWeek[];
  monthlyBy: RecurrenceMonthlyMode | null;
  endType: RecurrenceEndType;
  until: string | null;
  count: number | null;
}
