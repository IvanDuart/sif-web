import { BillingStatus } from './billing.model';

/**
 * `MANUAL`: la comida es texto libre (el modo de siempre).
 * `BEDCA`: la comida se compone con alimentos del catálogo y su gramaje.
 */
export type MenuCreationMode = 'MANUAL' | 'BEDCA';

/** Nivel de detalle nutricional que el centro permite mostrar (P2). */
export type NutrientDisplayMode = 'HIDDEN' | 'MACROS' | 'FULL';

/** Franja horaria del desglose de asistencia. `from` inclusivo, `to` exclusivo, en `HH:mm`. */
export interface AppointmentTimeBand {
  label: string;
  from: string;
  to: string;
}

export interface TenantPreferences {
  enable_vacation_module: boolean;
  enable_clock_in_module: boolean;
  ai_enabled?: boolean;
  /** Nivel de detalle nutricional visible para el centro (P2). */
  nutrient_display_mode?: NutrientDisplayMode;
  default_language: string;
  primary_color: string;
  keycloak_sync_mode: string;
  from_email: string;
  standard_vacation_days: number;
  active_anamnesis_fields?: string[];
  show_price?: boolean;
  enable_appointment_reminders?: boolean;
  menu_creation_mode?: MenuCreationMode;
  /** Objetivo de asistencia del centro, 0..1 (la UI lo edita en %). */
  attendance_target_rate?: number;
  /** Horas que separan «cancelada a tiempo» de «cancelada tarde». */
  cancellation_notice_threshold_hours?: number;
  /** Franjas horarias del desglose de asistencia (vacío = bandas por defecto). */
  appointment_time_bands?: AppointmentTimeBand[];
  /** Habilita los grupos de intercambio y el planificador por raciones (Fase 1). */
  exchange_groups_enabled?: boolean;
  /**
   * Permite que los pacientes vean y usen los intercambios (Fase 1B). El `GET`
   * devuelve `false` si no está configurado y solo tiene efecto cuando
   * `exchange_groups_enabled` también está activo.
   */
  patient_exchanges_enabled?: boolean;
  /**
   * Objetivo de agua por defecto del centro, en ml (250–10000). El `GET`
   * devuelve el valor efectivo (2000 si no está configurado).
   */
  default_water_goal_ml?: number;
  /**
   * Exige aceptar el consentimiento vigente a los pacientes (Fase 1C · C1).
   * Por defecto `false`; se cambia con `PATCH /tenant/{id}/preferences`.
   */
  consent_required?: boolean;
  /**
   * Máximo de citas activas por paciente (1-52, P9). El `GET` devuelve el valor
   * efectivo (1 si no está configurado).
   */
  max_active_appointments_per_patient?: number;
}

/**
 * Cuerpo de `PATCH /tenant/{tenantId}/preferences`: solo los campos enviados
 * se modifican. `gemini_api_key` es write-only y nunca se devuelve.
 */
export type TenantPreferencesPatch = Partial<TenantPreferences> & {
  gemini_api_key?: string;
};

/**
 * Campos de facturación que el backend serializa en `JsonViews.List` y
 * `JsonViews.Full` del tenant (Fase 0B). Los ids de Stripe no se exponen.
 */
export interface TenantBillingFields {
  billingStatus?: BillingStatus;
  billingExempt?: boolean;
  trialEndsAt?: string;
  paidUntil?: string;
  graceEndsAt?: string;
  suspendedAt?: string;
  subscriptionPriceCents?: number;
  billingEmail?: string;
  cancelAtPeriodEnd?: boolean;
}

export interface Tenant extends TenantBillingFields {
  id: string;
  name: string;
  cif: string;
  /** Moneda del centro para precios de citas (por defecto `EUR`). */
  currency?: string;
  /** Zona horaria IANA del centro (p. ej. `Europe/Madrid`). */
  timezone?: string;
  /** Hora local (0-23) de envío de los recordatorios de citas. */
  reminderHour?: number;
  address?: string;
  phone?: string;
  countryCode?: string;
  stateCode?: string;
  city?: string;
  createdAt?: string;
  updatedAt?: string;
  disabledAt?: string;
  enabled?: boolean;
  adminTenant?: boolean;
  preferences?: TenantPreferences;
}
