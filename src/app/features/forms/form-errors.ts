import { HttpErrorResponse } from '@angular/common/http';

import { problemDetailCode, problemDetailMessage } from '../../core/http/error.interceptor';
import {
  FORM_ANSWERS_INVALID_CODE,
  FORM_ASSIGNMENT_NOT_PENDING_CODE,
  FORM_DUE_DATE_PAST_CODE,
  FORM_INACTIVE_CODE,
  FORM_PATIENT_NOT_ACTIVE_CODE,
  FORM_SCHEMA_INVALID_CODE,
  FORM_TARGET_NOT_PATIENT_CODE,
} from '../../core/api/models/form.model';

/**
 * Traducción de los códigos estables de formularios. Devuelve `null` cuando el
 * código no es de este módulo: entonces manda el `detail` del backend.
 */
export function formErrorKey(error: HttpErrorResponse | null | undefined): string | null {
  switch (problemDetailCode(error)) {
    case FORM_PATIENT_NOT_ACTIVE_CODE:
      return 'forms.errors.patient_not_active';
    case FORM_DUE_DATE_PAST_CODE:
      return 'forms.errors.due_date_past';
    case FORM_TARGET_NOT_PATIENT_CODE:
      return 'forms.errors.target_not_patient';
    case FORM_INACTIVE_CODE:
      return 'forms.errors.form_inactive';
    case FORM_ASSIGNMENT_NOT_PENDING_CODE:
      return 'forms.errors.assignment_not_pending';
    case FORM_SCHEMA_INVALID_CODE:
      return 'forms.errors.schema_invalid';
    case FORM_ANSWERS_INVALID_CODE:
      return 'forms.errors.answers_invalid';
    default:
      return null;
  }
}

/** Texto de un error ya traducido: código conocido o `detail`/`title` del backend. */
export function formErrorMessage(
  error: HttpErrorResponse | null | undefined,
  translate: (key: string) => string,
  fallbackKey = 'common.error'
): string {
  const key = formErrorKey(error);
  if (key) return translate(key);
  return problemDetailMessage(error) ?? translate(fallbackKey);
}
