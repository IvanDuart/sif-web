/** Registro de auditoría de escrituras clínicas (T15/T16). Solo ADMIN (`VIEW_AUDIT_LOG`). */
export type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE';

/** Entidades auditadas por el backend (nombre de la clase Java). */
export const AUDITED_ENTITIES = [
  'AppUser',
  'UserTenantRole',
  'UserTenantProfile',
  'Appointment',
  'AppointmentSeries',
  'Menu',
  'Meal',
  'BodyMeasurement',
  'PatientEvent',
  'StoredFile',
] as const;
export type AuditedEntity = (typeof AUDITED_ENTITIES)[number];

/** Un cambio de campo: solo se guardan los campos que cambiaron (minimización RGPD). */
export interface AuditFieldChange {
  before?: unknown;
  after?: unknown;
}

export interface AuditLogEntry {
  id: string;
  action: AuditAction;
  entity: string;
  entityId: string;
  actorId: string | null;
  actorEmail: string | null;
  /**
   * En un UPDATE: `{campo: {before, after}}`. En un alta o un soft delete suele
   * venir vacío (la fila sigue en su tabla); en archivos, foto de metadatos.
   */
  changes: Record<string, AuditFieldChange | unknown> | null;
  ip: string | null;
  createdAt: string;
}

export interface AuditLogQuery {
  entity?: string;
  entityId?: string;
  action?: AuditAction;
  actor?: string;
  /** ISO-8601 (instante). */
  from?: string;
  to?: string;
  page?: number;
  size?: number;
}
