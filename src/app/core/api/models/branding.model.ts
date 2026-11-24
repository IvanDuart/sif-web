import { TenantPreferences, MenuCreationMode } from './tenant.model';

export interface TenantBrandingDto {
  name: string;
  primaryColor: string;
  defaultLanguage: string;
  logoUrl: string;
  logoPdfUrl?: string;
  address?: string;
  phone?: string;
  aiEnabled?: boolean;
  /** La clave Gemini es write-only: solo se expone si está configurada (T1). */
  hasApiKey?: boolean;
  /**
   * Decide qué editor de comida se pinta. Llega en el endpoint público de
   * branding, plano (no dentro de `preferences`). Ausente = `'MANUAL'`.
   */
  menuCreationMode?: MenuCreationMode;
  /**
   * Efectivo: `exchange_groups_enabled && patient_exchanges_enabled`. La web no
   * lo usa todavía, pero se modela para no perderlo al leer el branding.
   */
  patientExchangesEnabled?: boolean;
  preferences?: TenantPreferences;
}
