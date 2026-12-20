import { RecurrenceDto, RecurrenceRequest } from './recurrence.model';

export type AppointmentStatus = 'SCHEDULED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | 'PROPOSED';

export interface AppointmentDto {
  id: string;
  tenantId: string;
  nutritionistId: string;
  nutritionistName: string;
  patientId?: string | null;
  patientName?: string | null;
  typeId: string | null;
  typeName: string | null;
  typeColor?: string | null;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  notes: string | null;
  /** Precio congelado en el momento de crear la cita (T2). `null` en las citas
   *  ajenas que ve un paciente: solo llega la «franja ocupada». */
  price?: number | null;
  /** Moneda del centro en el momento de crear la cita (p. ej. `EUR`). */
  currency?: string | null;
  createdAt: string;
  /** Momento en que la cita pasó a `CANCELLED`. `null` si no aplica. */
  cancelledAt?: string | null;
  /**
   * Horas de antelación con que se canceló respecto a `startTime`.
   * Positivo = avisó con margen. `null` en cancelaciones históricas.
   */
  cancellationNoticeHours?: number | null;
  /** Motivo que escribió el paciente al cancelar desde la app (null si no lo dio o canceló el staff). */
  cancellationReason?: string | null;
  /** Serie recurrente de la cita (P9). `null` en las citas sueltas. */
  seriesId?: string | null;
}

/** Motivo por el que una fecha de una serie no cabe (P9). */
export type AppointmentConflict =
  | 'IN_PAST'
  | 'OVERLAP'
  | 'SLOT_BLOCKED'
  | 'HOLIDAY'
  | 'OUTSIDE_HOURS'
  | 'DUPLICATE';

/** `POST /appointments/series/preview`: calcula la serie sin crear nada. */
export interface AppointmentSeriesPreviewRequest {
  nutritionistId: string;
  patientId: string;
  typeId?: string;
  /** Primera fecha de la regla. */
  startTime: string;
  endTime?: string;
  /** En citas el fin es obligatorio (`NEVER` → `400 appointment_series_end_required`) y como mucho 52. */
  recurrence: RecurrenceRequest;
  /**
   * Al editar «esta y las siguientes»: las citas que se moverán no salen como
   * `OVERLAP` y `activeAppointments` ya las descuenta.
   */
  editingAppointmentId?: string | null;
}

export interface AppointmentSeriesOccurrence {
  startTime: string;
  endTime: string;
}

export interface AppointmentSeriesPreviewDto {
  occurrences: (AppointmentSeriesOccurrence & { conflict: AppointmentConflict | null })[];
  /** Límite de citas activas por paciente del centro. */
  maxActiveAppointments: number;
  /** Citas activas que ya tiene el paciente. */
  activeAppointments: number;
}

/** `POST /appointments/series`: las fechas finales elegidas tras la previsualización. */
export interface CreateAppointmentSeriesRequest {
  nutritionistId: string;
  patientId: string;
  typeId?: string;
  /** El `startTime` con el que se previsualizó: primera fecha de la regla. */
  startTime: string;
  recurrence: RecurrenceRequest;
  notes?: string;
  /** 2-52. */
  occurrences: AppointmentSeriesOccurrence[];
}

/**
 * `PUT /appointments/{id}/following`: edita esa cita y las siguientes activas.
 * Se previsualiza antes con `editingAppointmentId`. El paciente no cambia.
 */
export interface UpdateAppointmentSeriesRequest {
  nutritionistId: string;
  typeId?: string;
  /** Nueva primera fecha (la de esta cita, o la que se elija). */
  startTime: string;
  recurrence: RecurrenceRequest;
  notes?: string;
  /** 1-52. */
  occurrences: AppointmentSeriesOccurrence[];
}

export interface AppointmentSeriesDto {
  /** Al editar «esta y las siguientes» con citas anteriores, la serie se parte y llega el `id` nuevo. */
  id: string;
  recurrence: RecurrenceDto;
  /** Primera fecha de la regla. */
  firstStart: string;
  /** `GET /series/{id}` las trae todas, en cualquier estado. */
  appointments: AppointmentDto[];
}

/** Granularidad de la serie temporal del panel de métricas. */
export type MetricsGranularity = 'DAY' | 'WEEK' | 'MONTH' | 'QUARTER';

export interface AppointmentMetricsRangeDto {
  from: string;
  to: string;
}

export interface RevenueMetricsDto {
  total: number;
  currency: string;
  completedAppointments: number;
  averageTicket: number;
  patientsSeen: number;
}

export interface AttendanceMetricsDto {
  scheduled: number;
  attended: number;
  attendanceRate: number;
  noShow: number;
  cancelledInTime: number;
  cancelledLate: number;
  /** Siempre `null` por ahora: no existe el concepto de lista de espera. */
  recoveredSlots: number | null;
  /** Objetivo del centro normalizado a 0..1. */
  targetRate: number;
}

export interface NutritionistMetricsDto {
  nutritionistId: string;
  nutritionistName: string;
  revenue: number;
  scheduled: number;
  attended: number;
  attendanceRate: number;
  noShow: number;
}

export interface ServiceTypeMetricsDto {
  typeId: string | null;
  typeName: string;
  revenue: number;
  scheduled: number;
  attended: number;
  attendanceRate: number;
  noShow: number;
}

export interface TimeBandMetricsDto {
  label: string;
  scheduled: number;
  attended: number;
  attendanceRate: number;
}

/** Punto de una serie temporal (`series.revenue` / `series.attendanceRate`). */
export interface MetricsSeriesPointDto {
  label: string;
  from: string;
  to: string;
  value: number;
  /** Solo en `attendanceRate`: citas programadas del cubo (para contexto). */
  scheduled?: number;
}

export interface AppointmentMetricsSeriesDto {
  granularity: MetricsGranularity;
  revenue: MetricsSeriesPointDto[];
  attendanceRate: MetricsSeriesPointDto[];
}

export interface AppointmentMetricsDto {
  range: AppointmentMetricsRangeDto;
  revenue: RevenueMetricsDto;
  attendance: AttendanceMetricsDto;
  /** Vacío sin `MANAGE_TENANT` (no se expone el desglose del centro). */
  byNutritionist: NutritionistMetricsDto[];
  /** Vacío sin `MANAGE_TENANT`. */
  byServiceType: ServiceTypeMetricsDto[];
  byTimeBand: TimeBandMetricsDto[];
  series: AppointmentMetricsSeriesDto;
}

export interface AppointmentMetricsQuery {
  /** ISO-8601, inclusive. */
  from: string;
  /** ISO-8601, inclusive. */
  to: string;
  /** Solo se respeta con `MANAGE_TENANT`. */
  nutritionistId?: string;
  granularity?: MetricsGranularity;
  /** Nº de cubos de la serie (1..60). El último es el que contiene `to`. */
  bucketCount?: number;
}

export interface CreateAppointmentRequest {
  /**
   * Optional since V45. Staff must still provide it (backend responds 400
   * `error.appointment_nutritionist_required` when missing); patients omit it
   * and the backend resolves their titular nutritionist.
   */
  nutritionistId?: string;
  patientId?: string;
  patientName?: string;
  startTime: string;
  endTime?: string;
  typeId?: string;
  notes?: string;
  /**
   * Allows the new appointment to overlap another one of the same nutritionist.
   * Only effective for staff with `MANAGE_APPOINTMENTS`; ignored for patients.
   */
  allowOverlap?: boolean;
}

export interface UpdateAppointmentStatusRequest {
  status: Extract<AppointmentStatus, 'COMPLETED' | 'CANCELLED' | 'NO_SHOW'>;
}

export interface RescheduleAppointmentRequest {
  startTime?: string;
  endTime?: string;
  typeId?: string;
  notes?: string;
  /**
   * Allows moving the appointment to a slot that overlaps another one of the
   * same nutritionist. Only effective for staff with `MANAGE_APPOINTMENTS`.
   */
  allowOverlap?: boolean;
}

export interface NutritionistPatientDto {
  patientId: string;
  firstName: string;
  lastName: string;
  email: string;
  /** Inicio de la última cita `COMPLETED` (T7). */
  lastVisitDate: string | null;
  /** Inicio de la última cita `NO_SHOW` (T7). */
  lastNoShowDate: string | null;
  nextAppointment: string | null;
}
