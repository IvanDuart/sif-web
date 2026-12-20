/**
 * Lista de espera (P10).
 *
 * Staff y pacientes apuntan entradas con preferencias; cuando se libera un
 * hueco el staff lo ofrece a varios pacientes y el primero que acepta se queda
 * la cita. Ver `API_CONTRACT.md` del backend y README §22.
 */

export type WaitlistEntryStatus = 'WAITING' | 'BOOKED' | 'CANCELLED';
/** `EXPIRED` no se guarda: es una oferta `OPEN` cuyo hueco ya empezó. */
export type WaitlistOfferStatus = 'OPEN' | 'TAKEN' | 'WITHDRAWN' | 'EXPIRED';
export type WaitlistRecipientStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'MISSED';
export type DayOfWeek = 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY' | 'SUNDAY';

export const DAYS_OF_WEEK: readonly DayOfWeek[] = [
  'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY',
];

/** Alta y cambio de una entrada. Todo opcional. */
export interface WaitlistEntryRequest {
  /** Obligatorio si la crea el staff; el paciente lo omite (el backend lo ignora). */
  patientId?: string | null;
  /** `null` = con cualquier nutricionista. */
  nutritionistId?: string | null;
  typeId?: string | null;
  /** Cita activa del paciente que quiere adelantar: al aceptar se mueve. */
  appointmentId?: string | null;
  /** `YYYY-MM-DD`. */
  availableFrom?: string | null;
  availableUntil?: string | null;
  /** Vacío o `null` = cualquier día. */
  preferredDays?: DayOfWeek[] | null;
  /** `HH:mm`, hora local del centro. */
  preferredTimeFrom?: string | null;
  /** `HH:mm`; debe ser posterior a `preferredTimeFrom`. */
  preferredTimeTo?: string | null;
  notes?: string | null;
}

export interface WaitlistEntryDto {
  id: string;
  patientId: string;
  patientName: string;
  nutritionistId: string | null;
  nutritionistName: string | null;
  typeId: string | null;
  typeName: string | null;
  appointmentId: string | null;
  appointmentStartTime: string | null;
  availableFrom: string | null;
  availableUntil: string | null;
  /** Siempre array (vacío = cualquier día). */
  preferredDays: DayOfWeek[];
  /** `HH:mm:ss`. */
  preferredTimeFrom: string | null;
  preferredTimeTo: string | null;
  notes: string | null;
  status: WaitlistEntryStatus;
  createdAt: string;
}

export interface CreateWaitlistOfferRequest {
  nutritionistId: string;
  typeId?: string | null;
  /** ISO 8601 UTC. */
  startTime: string;
  endTime: string;
  /** 1-50 entradas en espera. */
  entryIds: string[];
  /** Cita cancelada que liberó el hueco, si la hay. */
  sourceAppointmentId?: string | null;
}

export interface WaitlistOfferRecipient {
  entryId: string;
  patientId: string;
  patientName: string;
  status: WaitlistRecipientStatus;
  respondedAt: string | null;
}

export interface WaitlistOfferDto {
  id: string;
  nutritionistId: string;
  nutritionistName: string;
  typeId: string | null;
  typeName: string | null;
  startTime: string;
  endTime: string;
  status: WaitlistOfferStatus;
  sourceAppointmentId: string | null;
  /** Cita resultante cuando alguien acepta. */
  appointmentId: string | null;
  createdAt: string;
  takenAt: string | null;
  /** Al paciente solo le llega su propia fila. */
  recipients: WaitlistOfferRecipient[];
}
