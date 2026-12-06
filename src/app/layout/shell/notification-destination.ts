import { UserType } from '../../core/api/models/user.model';

/** Adónde lleva «Ver» un aviso del buzón: comandos de `router.navigate`. */
export interface NotificationDestination {
  commands: unknown[];
  queryParams?: Record<string, string>;
}

/**
 * Destino de un aviso según su `data.type` y quién lo abre.
 *
 * Staff y paciente reciben tipos distintos pero comparten algunos (citas,
 * chat). Cada uno va a *su* pantalla: un paciente nunca aterriza en una página
 * del staff (el calendario del centro, la bandeja de hilos), porque ahí no
 * tiene nada que hacer.
 *
 * `null` = no se navega (el buzón ya muestra el aviso). Pasa con los tipos
 * desconocidos —avisos nuevos del backend— y con los del paciente cuya pantalla
 * aún no existe en la web.
 */
export function notificationDestination(
  data: Record<string, string> | null | undefined,
  userType: UserType | null | undefined
): NotificationDestination | null {
  const type = data?.['type'] ?? '';
  return userType === 'PATIENT' ? patientDestination(type, data ?? {}) : staffDestination(type, data ?? {});
}

function patientDestination(type: string, data: Record<string, string>): NotificationDestination | null {
  // Confirmada, movida, cancelada o recordatorio: su lista de citas.
  if (type.startsWith('APPOINTMENT_')) return { commands: ['/my-appointments'] };
  // Mensaje nuevo: su conversación, o su entrada de chat si el aviso no trae hilo.
  if (type === 'CHAT_MESSAGE') {
    const threadId = data['threadId'];
    return { commands: threadId ? ['/my-chat', threadId] : ['/my-chat'] };
  }
  // Formulario nuevo: ese formulario, o su lista si el aviso no trae asignación.
  if (type === 'FORM_ASSIGNED') {
    const assignmentId = data['entityId'];
    return { commands: assignmentId ? ['/my-forms', assignmentId] : ['/my-forms'] };
  }
  return null;
}

function staffDestination(type: string, data: Record<string, string>): NotificationDestination | null {
  const patientId = data['patientId'];

  if (type === 'CHAT_MESSAGE') return { commands: ['/chat/threads'] };

  // El paciente subió una medición: su ficha, en la pestaña de mediciones.
  if (type === 'MEASUREMENT_SUBMITTED') {
    return patientId ? { commands: ['/users', patientId], queryParams: { tab: 'measurements' } } : null;
  }

  // El paciente revocó el consentimiento: su ficha, para revisar el estado y el historial.
  if (type === 'CONSENT_REVOKED') {
    return patientId ? { commands: ['/users', patientId], queryParams: { tab: 'consent' } } : null;
  }

  // El paciente completó un formulario: su ficha, con esa asignación abierta.
  if (type === 'FORM_COMPLETED') {
    if (!patientId) return null;
    const assignmentId = data['entityId'];
    return {
      commands: ['/users', patientId],
      queryParams: assignmentId ? { tab: 'forms', assignment: assignmentId } : { tab: 'forms' },
    };
  }

  if (type.startsWith('APPOINTMENT_') || type === 'CALENDAR_NOTE_REMINDER') {
    return { commands: ['/appointments'] };
  }

  return null;
}
