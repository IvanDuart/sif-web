import { AppointmentDto, AppointmentStatus } from '../../core/api/models/appointment.model';
import {
  canCancel,
  canClose,
  canReschedule,
  groupAppointments,
  isActiveAppointment,
  knownNutritionistId,
  nextAppointment,
  statusAppearance,
  statusKey,
  visitDatesByPatient,
} from './appointment-rules';

const NOW = new Date('2026-12-06T12:00:00Z');

function appt(id: string, start: string, status: AppointmentStatus, nutritionistId = 'n1'): AppointmentDto {
  const end = new Date(new Date(start).getTime() + 30 * 60_000).toISOString();
  return { id, tenantId: 't', nutritionistId, nutritionistName: 'N', typeId: null, typeName: null, startTime: start, endTime: end, status, notes: null, createdAt: start };
}

describe('appointment rules', () => {
  it('an active appointment is scheduled or proposed and not over yet', () => {
    expect(isActiveAppointment(appt('a', '2026-12-10T09:00:00Z', 'SCHEDULED'), NOW)).toBeTrue();
    expect(isActiveAppointment(appt('b', '2026-12-10T09:00:00Z', 'PROPOSED'), NOW)).toBeTrue();
    // En curso: empezó pero no ha terminado.
    expect(isActiveAppointment(appt('c', '2026-12-06T11:50:00Z', 'SCHEDULED'), NOW)).toBeTrue();
    expect(isActiveAppointment(appt('d', '2026-12-01T09:00:00Z', 'SCHEDULED'), NOW)).toBeFalse();
    expect(isActiveAppointment(appt('e', '2026-12-10T09:00:00Z', 'CANCELLED'), NOW)).toBeFalse();
  });

  it('only a scheduled appointment that already started can be closed', () => {
    expect(canClose(appt('a', '2026-12-06T11:50:00Z', 'SCHEDULED'), NOW)).toBeTrue();
    expect(canClose(appt('b', '2026-12-01T09:00:00Z', 'SCHEDULED'), NOW)).toBeTrue();
    expect(canClose(appt('c', '2026-12-06T12:30:00Z', 'SCHEDULED'), NOW)).toBeFalse();
    expect(canClose(appt('d', '2026-12-10T09:00:00Z', 'SCHEDULED'), NOW)).toBeFalse();
    expect(canClose(appt('e', '2026-12-01T09:00:00Z', 'PROPOSED'), NOW)).toBeFalse();
    expect(canClose(appt('f', '2026-12-01T09:00:00Z', 'COMPLETED'), NOW)).toBeFalse();
  });

  it('cancel and reschedule only on upcoming open appointments', () => {
    const future = appt('a', '2026-12-10T09:00:00Z', 'SCHEDULED');
    expect(canCancel(future, NOW)).toBeTrue();
    expect(canReschedule(future, NOW)).toBeTrue();
    const ongoing = appt('b', '2026-12-06T11:50:00Z', 'SCHEDULED');
    expect(canCancel(ongoing, NOW)).toBeFalse();
    expect(canReschedule(ongoing, NOW)).toBeFalse();
    expect(canCancel(appt('c', '2026-12-10T09:00:00Z', 'CANCELLED'), NOW)).toBeFalse();
  });

  it('groups upcoming ascending, past descending, and finds the active one', () => {
    const list = [
      appt('past1', '2026-11-01T09:00:00Z', 'COMPLETED'),
      appt('late', '2026-12-28T09:00:00Z', 'SCHEDULED'),
      appt('soon', '2026-12-14T09:00:00Z', 'PROPOSED'),
      appt('past2', '2026-11-20T09:00:00Z', 'NO_SHOW'),
    ];
    const groups = groupAppointments(list, NOW);
    expect(groups.upcoming.map((a) => a.id)).toEqual(['soon', 'late']);
    expect(groups.past.map((a) => a.id)).toEqual(['past2', 'past1']);
    expect(groups.active?.id).toBe('soon');
    expect(groups.pendingCount).toBe(1);
  });

  it('labels a scheduled appointment by whether it already happened', () => {
    expect(statusKey(appt('a', '2026-12-10T09:00:00Z', 'SCHEDULED'), NOW)).toBe('my_appointments.status_confirmed');
    expect(statusKey(appt('b', '2026-12-01T09:00:00Z', 'SCHEDULED'), NOW)).toBe('my_appointments.status_unclosed');
    expect(statusKey(appt('c', '2026-12-10T09:00:00Z', 'PROPOSED'), NOW)).toBe('my_appointments.status_pending');
  });

  it('gives staff their own vocabulary, with «pendiente de cierre» for unclosed past appointments', () => {
    expect(statusKey(appt('a', '2026-12-10T09:00:00Z', 'SCHEDULED'), NOW, 'staff')).toBe('appointments.status_scheduled');
    expect(statusKey(appt('b', '2026-12-01T09:00:00Z', 'SCHEDULED'), NOW, 'staff')).toBe('appointments.status_unclosed');
    expect(statusKey(appt('c', '2026-12-10T09:00:00Z', 'PROPOSED'), NOW, 'staff')).toBe('appointments.status_proposed');
    expect(statusKey(appt('d', '2026-12-01T09:00:00Z', 'NO_SHOW'), NOW, 'staff')).toBe('appointments.status_no_show');
  });

  it('shows a no-show as negative', () => {
    expect(statusAppearance(appt('a', '2026-12-01T09:00:00Z', 'NO_SHOW'))).toBe('negative');
    expect(statusAppearance(appt('b', '2026-12-01T09:00:00Z', 'COMPLETED'))).toBe('positive');
    expect(statusAppearance(appt('c', '2026-12-10T09:00:00Z', 'PROPOSED'))).toBe('warning');
  });

  it('the next appointment is the closest active one that has not started', () => {
    const list = [
      appt('late', '2026-12-20T09:00:00Z', 'SCHEDULED'),
      appt('cancelled', '2026-12-07T09:00:00Z', 'CANCELLED'),
      appt('running', '2026-12-06T11:50:00Z', 'SCHEDULED'),
      appt('soon', '2026-12-08T09:00:00Z', 'PROPOSED'),
    ];
    expect(nextAppointment(list, NOW)?.id).toBe('soon');
    expect(nextAppointment([appt('x', '2026-12-01T09:00:00Z', 'SCHEDULED')], NOW)).toBeNull();
  });

  it('takes the nutritionist of the most recent appointment', () => {
    expect(knownNutritionistId([appt('a', '2026-01-01T09:00:00Z', 'COMPLETED', 'old'), appt('b', '2026-11-01T09:00:00Z', 'COMPLETED', 'new')])).toBe('new');
    expect(knownNutritionistId([])).toBeNull();
  });

  it('works out last visit, last no-show and next appointment per patient', () => {
    const forPatient = (a: AppointmentDto, patientId: string | null) => ({ ...a, patientId });
    const dates = visitDatesByPatient(
      [
        forPatient(appt('a', '2026-11-01T09:00:00Z', 'COMPLETED'), 'p1'),
        forPatient(appt('b', '2026-11-20T09:00:00Z', 'COMPLETED'), 'p1'),
        forPatient(appt('c', '2026-11-10T09:00:00Z', 'NO_SHOW'), 'p1'),
        forPatient(appt('d', '2026-12-20T09:00:00Z', 'SCHEDULED'), 'p1'),
        forPatient(appt('e', '2026-12-10T09:00:00Z', 'SCHEDULED'), 'p1'),
        forPatient(appt('f', '2026-12-08T09:00:00Z', 'CANCELLED'), 'p2'),
        forPatient(appt('g', '2026-12-09T09:00:00Z', 'COMPLETED'), null),
      ],
      NOW,
    );
    expect(dates.get('p1')).toEqual({
      lastVisitDate: '2026-11-20T09:00:00Z',
      lastNoShowDate: '2026-11-10T09:00:00Z',
      nextAppointmentDate: '2026-12-10T09:00:00Z',
    });
    expect(dates.get('p2')).toEqual({ lastVisitDate: null, lastNoShowDate: null, nextAppointmentDate: null });
    expect(dates.size).toBe(2);
  });
});
