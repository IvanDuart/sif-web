import { RecurrenceDto, RecurrenceRequest } from './recurrence.model';

/**
 * Notas personales de calendario del profesional (recordatorios y bloqueos).
 *
 * Son **privadas de su autor**: el backend resuelve el autor desde el JWT y
 * filtra siempre por él, así que ni un `ADMIN` ve las de otro profesional. Una
 * entrada ajena responde `404`, no `403`, para no revelar que existe.
 *
 * Ver `doc/frontend/appointments/calendario_notas_nutricionista_frontend.md`.
 */

/**
 * El tipo decide el comportamiento completo de la entrada:
 * - `REMINDER`: nota informativa, no afecta a las citas.
 * - `TIME_BLOCK`: franja no disponible, bloquea agendar y reagendar.
 */
export type CalendarNoteType = 'REMINDER' | 'TIME_BLOCK';

export interface CalendarNoteDto {
  id: string;
  tenantId: string;
  /** Autor. Lo asigna el backend desde el JWT; nunca se envía en un request. */
  readonly nutritionistId: string;
  type: CalendarNoteType;
  title: string;
  description: string | null;
  /** ISO 8601 en UTC. */
  startTime: string;
  /** ISO 8601 en UTC. Nunca es `null`: si no se envía al crear, se copia de `startTime`. */
  endTime: string;
  /** Marca de presentación: no cambia el cálculo de solapamientos. */
  allDay: boolean;
  /** Texto libre de 20 caracteres. El backend no lo valida ni lo interpreta. */
  color: string | null;
  reminderMinutesBefore: number | null;
  /** Derivado (`startTime - reminderMinutesBefore`). Solo lectura. */
  readonly remindAt: string | null;
  /** Cuándo se envió el push. Solo lectura, solo informativo. */
  readonly reminderSentAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string | null;
  /** Serie recurrente a la que pertenece, o `null` si es una entrada suelta. */
  readonly seriesId: string | null;
}

export interface CreateCalendarNoteRequest {
  type: CalendarNoteType;
  /** Obligatorio, no vacío ni solo espacios, máx. 255. */
  title: string;
  description?: string | null;
  /**
   * ISO 8601. **Admite el pasado**, a diferencia de las citas: no reutilizar el
   * validador de fecha futura.
   */
  startTime: string;
  /** Si se omite se copia `startTime`. Obligatorio de facto en `TIME_BLOCK`. */
  endTime?: string | null;
  allDay?: boolean;
  /** Máx. 20 caracteres. Ver `CALENDAR_NOTE_PALETTE`. */
  color?: string | null;
  /** Debe ser `> 0`; omitir para no programar aviso. */
  reminderMinutesBefore?: number | null;
  /**
   * Permite crear un `TIME_BLOCK` que pisa una cita `SCHEDULED`. Es el mismo
   * flag que ya existe en las citas y cubre ambas comprobaciones.
   */
  allowOverlap?: boolean;
}

/**
 * Actualización **parcial**: todo campo ausente o `null` se deja como estaba.
 *
 * Por eso `reminderMinutesBefore: null` **no** quita el aviso; hay que enviar
 * `clearReminder: true` (si se envían ambos, gana `clearReminder`).
 */
export interface UpdateCalendarNoteRequest {
  type?: CalendarNoteType;
  title?: string;
  description?: string | null;
  startTime?: string;
  endTime?: string | null;
  allDay?: boolean;
  color?: string | null;
  reminderMinutesBefore?: number | null;
  /** Única forma de eliminar el aviso push. */
  clearReminder?: boolean;
  allowOverlap?: boolean;
}

/**
 * Recordatorios y bloqueos recurrentes. Mismo modelo que las citas recurrentes
 * (P9): se previsualizan las fechas, se eligen y se confirman. A diferencia de
 * las citas, pueden no tener fin: la previsualización trae solo un año vista y
 * el servidor crea cada noche las siguientes.
 */
export interface CalendarNoteSeriesPreviewRequest {
  type: CalendarNoteType;
  startTime: string;
  endTime?: string | null;
  /** `NEVER` permitido. */
  recurrence: RecurrenceRequest;
}

export interface CalendarNoteSeriesPreviewOccurrence {
  startTime: string;
  endTime: string;
  /** Solo puede ser `true` en un bloqueo: un recordatorio no ocupa la agenda. */
  overlapsAppointment: boolean;
}

export interface CalendarNoteSeriesPreviewDto {
  /** Hasta un año vista, aunque la serie termine más tarde o nunca. */
  occurrences: CalendarNoteSeriesPreviewOccurrence[];
  /** La serie sigue después de la última fecha devuelta (sin fin o fin lejano). */
  continuesAfter: boolean;
}

/** `POST /calendar-notes/series` y `PUT /calendar-notes/{id}/following`. */
export interface CreateCalendarNoteSeriesRequest {
  type: CalendarNoteType;
  title: string;
  description?: string | null;
  allDay?: boolean;
  color?: string | null;
  reminderMinutesBefore?: number | null;
  /** El `startTime` con el que se previsualizó: primera fecha de la regla. */
  startTime: string;
  recurrence: RecurrenceRequest;
  /** Crea los bloqueos aunque pisen citas. Sin él, `409` y no se crea ninguno. */
  allowOverlap?: boolean;
  /** 1-400 fechas finales, tras quitar o mover las que no interesan. */
  occurrences: { startTime: string; endTime: string }[];
}

export interface CalendarNoteSeriesDto {
  /** Al editar «esta y las siguientes» con notas anteriores, la serie se parte y llega el `id` nuevo. */
  id: string;
  recurrence: RecurrenceDto;
  /** Primera fecha de la regla. */
  firstStart: string;
  notes: CalendarNoteDto[];
}
