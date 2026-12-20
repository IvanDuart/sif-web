import { ApiErrorLike, apiErrorText, resolveAppointmentError } from './appointment-errors';

/** Códigos de la lista de espera (P10) y su clave i18n. */
const WAITLIST_ERROR_KEYS: readonly (readonly [code: string, key: string])[] = [
  ['error.waitlist_patient_required', 'waitlist.error_patient_required'],
  ['error.waitlist_invalid_preferences', 'waitlist.error_invalid_preferences'],
  ['error.waitlist_appointment_invalid', 'waitlist.error_appointment_invalid'],
  ['error.waitlist_entry_not_waiting', 'waitlist.error_entry_not_waiting'],
  ['error.waitlist_entry_not_found', 'waitlist.error_entry_not_found'],
  ['error.waitlist_offer_not_found', 'waitlist.error_offer_not_found'],
  ['error.waitlist_already_waiting', 'waitlist.error_already_waiting'],
  ['error.waitlist_slot_not_available', 'waitlist.error_slot_not_available'],
  ['error.waitlist_offer_not_available', 'waitlist.error_offer_not_available'],
];

/** Clave i18n del error de lista de espera, o `null` si no es uno de sus códigos. */
export function waitlistErrorKey(err: ApiErrorLike | null | undefined): string | null {
  const text = apiErrorText(err).toLowerCase();
  if (!text) return null;
  const match = WAITLIST_ERROR_KEYS.find(([code]) => text.includes(code));
  return match ? match[1] : null;
}

/**
 * `409` al aceptar: otro paciente fue más rápido, la oferta se retiró o caducó,
 * o el hueco ya no está libre. Para el paciente es lo mismo: ya no está.
 */
export function isOfferGone(err: ApiErrorLike | null | undefined): boolean {
  return waitlistErrorKey(err) === 'waitlist.error_offer_not_available'
    || waitlistErrorKey(err) === 'waitlist.error_offer_not_found';
}

/**
 * Texto a mostrar. Primero los códigos propios; después los de citas (al
 * aceptar puede saltar el límite de citas activas), que ya saben mostrar el
 * mensaje del backend si no lo reconocen.
 */
export function resolveWaitlistError(
  err: ApiErrorLike | null | undefined,
  fallbackKey: string,
  translate: (key: string) => string
): string {
  const key = waitlistErrorKey(err);
  if (key) return translate(key);
  return resolveAppointmentError(err, fallbackKey, translate);
}
