import { AppointmentDto } from '../../core/api/models/appointment.model';

/**
 * Reglas de las citas del paciente, las mismas que la app (`PatientEvent`).
 * En un solo sitio para que la lista, la tarjeta del panel y los botones no
 * discrepen sobre qué es una cita «activa».
 */

function endOf(appointment: AppointmentDto): number {
  return new Date(appointment.endTime || appointment.startTime).getTime();
}

/**
 * Pendiente o confirmada y sin terminar. Es lo que el backend llama «cita
 * activa»: con una, pedir otra da `409` y lo que toca es reagendarla.
 */
export function isActiveAppointment(appointment: AppointmentDto, now = new Date()): boolean {
  if (appointment.status !== 'SCHEDULED' && appointment.status !== 'PROPOSED') return false;
  return endOf(appointment) > now.getTime();
}

export function isUpcoming(appointment: AppointmentDto, now = new Date()): boolean {
  return new Date(appointment.startTime).getTime() > now.getTime();
}

/** El servidor decide el plazo; aquí solo se ofrece lo que podría cancelarse. */
export function canCancel(appointment: AppointmentDto, now = new Date()): boolean {
  return isUpcoming(appointment, now) && (appointment.status === 'SCHEDULED' || appointment.status === 'PROPOSED');
}

export function canReschedule(appointment: AppointmentDto, now = new Date()): boolean {
  return isActiveAppointment(appointment, now) && isUpcoming(appointment, now);
}

/** Etiqueta de estado. Una agendada cuya hora ya pasó sin cerrarse se lee «pendiente de cierre». */
export function statusKey(appointment: AppointmentDto, now = new Date()): string {
  switch (appointment.status) {
    case 'COMPLETED':
      return 'appointments.status_completed';
    case 'CANCELLED':
      return 'appointments.status_cancelled';
    case 'NO_SHOW':
      return 'appointments.status_no_show';
    case 'PROPOSED':
      return 'my_appointments.status_pending';
    default:
      return isUpcoming(appointment, now) ? 'my_appointments.status_confirmed' : 'my_appointments.status_unclosed';
  }
}

export function statusAppearance(appointment: AppointmentDto): 'positive' | 'warning' | 'negative' | 'neutral' | 'info' {
  switch (appointment.status) {
    case 'COMPLETED':
      return 'positive';
    case 'PROPOSED':
      return 'warning';
    case 'NO_SHOW':
      return 'negative';
    case 'SCHEDULED':
      return 'info';
    default:
      return 'neutral';
  }
}

export interface PatientAppointmentGroups {
  /** Próximas, de la más cercana a la más lejana. */
  upcoming: AppointmentDto[];
  /** Historial, de la más reciente a la más antigua. */
  past: AppointmentDto[];
  /** La cita que bloquea pedir otra, si la hay. */
  active: AppointmentDto | null;
  pendingCount: number;
}

export function groupAppointments(list: AppointmentDto[], now = new Date()): PatientAppointmentGroups {
  const time = (a: AppointmentDto) => new Date(a.startTime).getTime();
  const upcoming = list.filter((a) => isUpcoming(a, now)).sort((a, b) => time(a) - time(b));
  const past = list.filter((a) => !isUpcoming(a, now)).sort((a, b) => time(b) - time(a));
  const active = list.filter((a) => isActiveAppointment(a, now)).sort((a, b) => time(a) - time(b))[0] ?? null;
  return {
    upcoming,
    past,
    active,
    pendingCount: list.filter((a) => a.status === 'PROPOSED' && isUpcoming(a, now)).length,
  };
}

/**
 * Nutricionista cuya agenda sirve para descontar huecos ocupados al pedir cita:
 * el de la cita más reciente. El paciente no lo elige (el backend asigna su
 * titular); sin ninguna cita previa se ofrece el horario del centro.
 */
export function knownNutritionistId(list: AppointmentDto[]): string | null {
  const sorted = [...list].sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
  return sorted.find((a) => !!a.nutritionistId)?.nutritionistId ?? null;
}
