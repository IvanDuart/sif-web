import { notificationDestination } from './notification-destination';

describe('notificationDestination', () => {
  describe('paciente', () => {
    it('nunca aterriza en el calendario del staff: los avisos de cita llevan a «Mis citas»', () => {
      for (const type of ['APPOINTMENT_CREATED', 'APPOINTMENT_RESCHEDULED', 'APPOINTMENT_REMINDER']) {
        expect(notificationDestination({ type }, 'PATIENT')).withContext(type).toEqual({ commands: ['/my-appointments'] });
      }
    });

    it('chat y formularios no navegan mientras no tengan pantalla de paciente', () => {
      expect(notificationDestination({ type: 'CHAT_MESSAGE', threadId: 'th1' }, 'PATIENT')).toBeNull();
      expect(notificationDestination({ type: 'FORM_ASSIGNED', entityId: 'f1' }, 'PATIENT')).toBeNull();
    });

    it('ignora los tipos desconocidos', () => {
      expect(notificationDestination({ type: 'SOMETHING_NEW' }, 'PATIENT')).toBeNull();
    });
  });

  describe('staff', () => {
    it('chat → bandeja de hilos', () => {
      expect(notificationDestination({ type: 'CHAT_MESSAGE' }, 'STAFF')).toEqual({ commands: ['/chat/threads'] });
    });

    it('citas y notas de calendario → calendario', () => {
      expect(notificationDestination({ type: 'APPOINTMENT_REQUESTED' }, 'STAFF')).toEqual({ commands: ['/appointments'] });
      expect(notificationDestination({ type: 'CALENDAR_NOTE_REMINDER' }, 'STAFF')).toEqual({ commands: ['/appointments'] });
    });

    it('avisos de un paciente → su ficha en la pestaña que toca', () => {
      expect(notificationDestination({ type: 'MEASUREMENT_SUBMITTED', patientId: 'p1' }, 'STAFF'))
        .toEqual({ commands: ['/users', 'p1'], queryParams: { tab: 'measurements' } });
      expect(notificationDestination({ type: 'CONSENT_REVOKED', patientId: 'p1' }, 'STAFF'))
        .toEqual({ commands: ['/users', 'p1'], queryParams: { tab: 'consent' } });
      expect(notificationDestination({ type: 'FORM_COMPLETED', patientId: 'p1', entityId: 'a1' }, 'STAFF'))
        .toEqual({ commands: ['/users', 'p1'], queryParams: { tab: 'forms', assignment: 'a1' } });
      expect(notificationDestination({ type: 'FORM_COMPLETED', patientId: 'p1' }, 'STAFF'))
        .toEqual({ commands: ['/users', 'p1'], queryParams: { tab: 'forms' } });
    });

    it('sin paciente en los datos no navega', () => {
      expect(notificationDestination({ type: 'MEASUREMENT_SUBMITTED' }, 'STAFF')).toBeNull();
    });

    it('el superadmin (sin userType) se trata como staff', () => {
      expect(notificationDestination({ type: 'CHAT_MESSAGE' }, undefined)).toEqual({ commands: ['/chat/threads'] });
    });
  });
});
