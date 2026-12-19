import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { of, throwError } from 'rxjs';

import type { AppointmentDto } from '../../../core/api/models/appointment.model';
import type { TenantScheduleAssignmentDto } from '../../../core/api/models/schedule.model';
import { AppointmentService } from '../../../core/api/services/appointment.api';
import { ScheduleService } from '../../../core/api/services/schedule.api';
import { AuthService } from '../../../core/auth/auth.service';
import { PermissionsService } from '../../../core/permissions/permissions.service';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { MascotFillService } from './fill/mascot-fill.service';
import { DAY_END_KEY, MascotDayEndService, dayEndFor, dayVerdict, localDay } from './mascot-day-end.service';
import { MascotLifeService } from './mascot-life.service';
import { MascotMoodService } from './mascot-mood.service';
import { MascotPreferencesService } from './mascot-preferences.service';
import { MascotStateService } from '../mascot-state.service';

/** Un horario de lunes a viernes: mañana de 9 a 14 y tarde de 15 a 17; el sábado, de 10 a 13. */
const SCHEDULE: TenantScheduleAssignmentDto[] = [
  {
    id: 'a1',
    scheduleId: 's1',
    year: 2026,
    validFrom: '2026-01-01',
    validTo: '2026-12-31',
    schedule: {
      id: 's1',
      name: 'Invierno',
      color: '#000000',
      enabled: true,
      createdAt: '',
      updatedAt: '',
      details: [
        ...[1, 2, 3, 4, 5].flatMap((dayOfWeek) => [
          { dayOfWeek, startTime: '09:00:00', endTime: '14:00:00' },
          { dayOfWeek, startTime: '15:00:00', endTime: '17:00:00' },
        ]),
        { dayOfWeek: 6, startTime: '10:00', endTime: '13:00' },
      ],
    },
  },
];

/** Martes 15 de diciembre de 2026, a la hora que se diga. */
const tuesdayAt = (hours: number, minutes = 0) => new Date(2026, 11, 15, hours, minutes);

const appointment = (status: AppointmentDto['status']) => ({ status }) as AppointmentDto;

describe('el fin de jornada del centro', () => {
  it('es el cierre del último tramo de ese día', () => {
    expect(dayEndFor(SCHEDULE, tuesdayAt(10))?.getHours()).toBe(17);
  });

  it('sigue el día de la semana', () => {
    expect(dayEndFor(SCHEDULE, new Date(2026, 11, 19, 9))?.getHours()).toBe(13);
  });

  it('un día sin tramos no tiene fin de jornada', () => {
    expect(dayEndFor(SCHEDULE, new Date(2026, 11, 20, 12))).toBeNull();
  });

  it('fuera de la vigencia del horario, tampoco', () => {
    expect(dayEndFor(SCHEDULE, new Date(2027, 0, 5, 12))).toBeNull();
  });

  it('con citas por cerrar no hay veredicto; sin ellas, cuenta las completadas', () => {
    expect(dayVerdict([appointment('COMPLETED'), appointment('SCHEDULED')])).toBeNull();
    expect(dayVerdict([appointment('PROPOSED')])).toBeNull();
    expect(dayVerdict([appointment('COMPLETED'), appointment('CANCELLED'), appointment('COMPLETED')])).toEqual({
      completed: 2,
    });
    expect(dayVerdict([])).toEqual({ completed: 0 });
  });
});

describe('cuándo saca pecho al acabar el día', () => {
  let service: MascotDayEndService;
  let mood: MascotMoodService;
  let agenda: AppointmentDto[];
  let schedules: jasmine.SpyObj<ScheduleService>;
  let appointments: jasmine.SpyObj<AppointmentService>;
  let celebrations: ReturnType<typeof signal<boolean>>;

  const TEXTS = {
    assistant: {
      day_end: { title: 'Jornada terminada', text: '{{ count }} citas cerradas', text_empty: 'Día tranquilo' },
    },
  };

  beforeEach(() => {
    localStorage.removeItem(DAY_END_KEY);
    agenda = [appointment('COMPLETED'), appointment('COMPLETED'), appointment('NO_SHOW')];
    celebrations = signal(true);
    schedules = jasmine.createSpyObj<ScheduleService>('ScheduleService', ['getAssignments']);
    schedules.getAssignments.and.returnValue(of(SCHEDULE));
    appointments = jasmine.createSpyObj<AppointmentService>('AppointmentService', ['getByNutritionist']);
    appointments.getByNutritionist.and.callFake(() =>
      of({ content: agenda, page: { size: 200, number: 0, totalElements: agenda.length, totalPages: 1 } }),
    );

    TestBed.configureTestingModule({
      imports: [
        TranslocoTestingModule.forRoot({
          langs: { es: TEXTS },
          translocoConfig: { availableLangs: ['es'], defaultLang: 'es' },
          preloadLangs: true,
        }),
      ],
      providers: [
        { provide: ScheduleService, useValue: schedules },
        { provide: AppointmentService, useValue: appointments },
        { provide: AuthService, useValue: { user: signal({ id: 'u1' }) } },
        { provide: PermissionsService, useValue: { has: (code: string) => code === 'VIEW_APPOINTMENTS' } },
        { provide: TenantContextService, useValue: { currentTenantId: signal('t1') } },
        {
          provide: MascotStateService,
          useValue: {
            visible: signal(true),
            open: signal(false),
            wardrobeOpen: signal(false),
            sending: signal(false),
            pendingAction: signal(null),
          },
        },
        { provide: MascotFillService, useValue: { filling: signal(false) } },
        { provide: MascotLifeService, useValue: { away: signal(false), attend: () => undefined } },
        { provide: MascotPreferencesService, useValue: { celebrations } },
      ],
    });
    service = TestBed.inject(MascotDayEndService);
    mood = TestBed.inject(MascotMoodService);
  });

  afterEach(() => {
    service.stop();
    mood.calm();
    mood.unsay();
    localStorage.removeItem(DAY_END_KEY);
  });

  it('antes del cierre no hace nada ni pide la agenda', () => {
    service.check(tuesdayAt(16, 59));
    expect(appointments.getByNutritionist).not.toHaveBeenCalled();
    expect(mood.note()).toBeNull();
  });

  it('al cierre, con la agenda limpia, saca pecho y cuenta lo hecho', () => {
    service.check(tuesdayAt(17, 1));
    expect(mood.mood()?.kind).toBe('proud');
    expect(mood.note()?.title).toBe('Jornada terminada');
    expect(mood.note()?.text).toBe('2 citas cerradas');
    expect(mood.note()?.tone).toBe('celebrate');
  });

  it('pide la agenda de la persona, de hoy, y en silencio', () => {
    service.check(tuesdayAt(17, 1));
    const [tenantId, userId, , , , , , , context] = appointments.getByNutritionist.calls.mostRecent().args;
    expect([tenantId, userId]).toEqual(['t1', 'u1']);
    expect(context).toBeDefined();
  });

  it('con una cita aún programada, no felicita ni insiste', () => {
    agenda = [appointment('COMPLETED'), appointment('SCHEDULED')];
    service.check(tuesdayAt(17, 1));
    expect(mood.note()).toBeNull();
    service.check(tuesdayAt(17, 30));
    expect(appointments.getByNutritionist).toHaveBeenCalledTimes(1);
  });

  it('un día sin citas también se despide', () => {
    agenda = [];
    service.check(tuesdayAt(17, 1));
    expect(mood.note()?.text).toBe('Día tranquilo');
  });

  it('sólo una vez al día', () => {
    service.check(tuesdayAt(17, 1));
    mood.unsay();
    service.check(tuesdayAt(17, 2));
    expect(appointments.getByNutritionist).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(DAY_END_KEY)).toBe(localDay(tuesdayAt(17)));
  });

  it('abrir la aplicación a medianoche no es acabar la jornada', () => {
    service.check(tuesdayAt(23, 30));
    expect(appointments.getByNutritionist).not.toHaveBeenCalled();
  });

  it('con las celebraciones apagadas, nada', () => {
    celebrations.set(false);
    service.check(tuesdayAt(17, 1));
    expect(schedules.getAssignments).not.toHaveBeenCalled();
  });

  it('si el horario no se puede leer, se queda sin celebrar y sin errores', () => {
    schedules.getAssignments.and.returnValue(throwError(() => new Error('403')));
    service.check(tuesdayAt(17, 1));
    service.check(tuesdayAt(17, 2));
    expect(schedules.getAssignments).toHaveBeenCalledTimes(1);
    expect(mood.note()).toBeNull();
  });
});
