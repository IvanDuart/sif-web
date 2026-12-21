import { AppointmentDto } from '../../core/api/models/appointment.model';

/**
 * Reglas de las citas, las mismas que la app (`PatientEvent`), para el
 * paciente y para el staff. En un solo sitio para que la ficha, el panel, la
 * página de staff y «Mis citas» no discrepen sobre qué es una cita «activa»,
 * «próxima» o «pendiente de cierre» (ver GLOSSARY.md).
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

/**
 * Marcar atendida o no presentada: solo una agendada que ya empezó. Lo que
 * aún no ha llegado no puede haber ocurrido.
 */
export function canClose(appointment: AppointmentDto, now = new Date()): boolean {
  return appointment.status === 'SCHEDULED' && !isUpcoming(appointment, now);
}

/** Para quién se rotula la cita: el paciente lee «confirmada», el staff «agendada». */
export type StatusAudience = 'patient' | 'staff';

export type StatusAppearance = 'positive' | 'warning' | 'negative' | 'neutral' | 'info';

/**
 * Clave i18n del estado. Una agendada cuya hora ya pasó sin cerrarse se lee
 * «pendiente de cierre» en las dos vistas.
 */
export function statusKey(appointment: AppointmentDto, now = new Date(), audience: StatusAudience = 'patient'): string {
  if (audience === 'staff') {
    if (appointment.status === 'SCHEDULED' && !isUpcoming(appointment, now)) return 'appointments.status_unclosed';
    return `appointments.status_${appointment.status.toLowerCase()}`;
  }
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

/** Apariencia de `tuiBadge`. Una no presentada es siempre negativa. */
export function statusAppearance(appointment: AppointmentDto): StatusAppearance {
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

/** La cita próxima y activa más cercana: la que se enseña como «próxima cita». */
export function nextAppointment(list: AppointmentDto[], now = new Date()): AppointmentDto | null {
  const time = (a: AppointmentDto) => new Date(a.startTime).getTime();
  return list.filter((a) => canReschedule(a, now)).sort((a, b) => time(a) - time(b))[0] ?? null;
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

/** Fechas de visita de un paciente, las mismas que da el listado del backend. */
export interface PatientVisitDates {
  lastVisitDate: string | null;
  lastNoShowDate: string | null;
  nextAppointmentDate: string | null;
}

/**
 * Última visita, última ausencia y próxima cita de cada paciente, calculadas
 * sobre las citas que se le pasan (p. ej. solo las de un profesional, para que
 * la nutricionista vea lo suyo y no las fechas de todo el centro).
 */
export function visitDatesByPatient(
  list: readonly AppointmentDto[],
  now = new Date(),
): Map<string, PatientVisitDates> {
  const byPatient = new Map<string, AppointmentDto[]>();
  for (const appointment of list) {
    if (!appointment.patientId) continue;
    const group = byPatient.get(appointment.patientId) ?? [];
    group.push(appointment);
    byPatient.set(appointment.patientId, group);
  }
  const latest = (group: AppointmentDto[], status: AppointmentDto['status']) =>
    group
      .filter((a) => a.status === status && new Date(a.startTime).getTime() <= now.getTime())
      .reduce<string | null>(
        (best, a) => (best === null || new Date(a.startTime) > new Date(best) ? a.startTime : best),
        null,
      );

  const result = new Map<string, PatientVisitDates>();
  byPatient.forEach((group, patientId) => {
    result.set(patientId, {
      lastVisitDate: latest(group, 'COMPLETED'),
      lastNoShowDate: latest(group, 'NO_SHOW'),
      nextAppointmentDate: nextAppointment(group, now)?.startTime ?? null,
    });
  });
  return result;
}
