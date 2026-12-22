import {Component, inject, signal, OnInit, AfterViewInit, OnDestroy, ViewChild, computed, effect, untracked, ChangeDetectionStrategy} from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subject, Observable, of, debounceTime, distinctUntilChanged, switchMap, map } from 'rxjs';
import { TuiDropdown, TuiTextfield, TuiLabel, TuiFilterByInputPipe, TuiButton, TuiCheckbox, TuiInput, TuiNotification } from '@taiga-ui/core';
import {
  TuiTextarea,
  TuiComboBox,
  TuiDataListWrapper,
  TuiChevron,
  TuiInputDate,
  TuiInputTime,
  TuiInputDateTime,
  TuiSelect,
  TuiBadge
} from '@taiga-ui/kit';
import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import { injectContext } from '@taiga-ui/polymorpheus';
import type { TuiDialogContext } from '@taiga-ui/core';

import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { FullCalendarComponent, FullCalendarModule } from '@fullcalendar/angular';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { DateClickArg } from '@fullcalendar/interaction';
import esLocale from '@fullcalendar/core/locales/es';
import type { CalendarOptions, EventSourceInput } from '@fullcalendar/core';

import { AppointmentService } from '../../core/api/services/appointment.api';
import { AppointmentTypeService } from '../../core/api/services/appointment-type.api';
import { UserTenantRoleService } from '../../core/api/services/user-tenant-role.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import {
  AppointmentConflict,
  AppointmentDto,
  AppointmentSeriesPreviewRequest,
  CreateAppointmentRequest,
  RescheduleAppointmentRequest,
} from '../../core/api/models/appointment.model';
import { RecurrenceRequest } from '../../core/api/models/recurrence.model';
import { currentDateLocale } from '../../shared/utils/date';
import { RecurrenceEditor } from '../../shared/recurrence/recurrence-editor';
import {
  defaultRecurrence,
  recurrenceFromDto,
  remainingCount,
  toRecurrenceRequest,
  validateRecurrence,
} from '../../shared/recurrence/recurrence';
import {
  ApiErrorLike,
  isOverlapConflict,
  resolveAppointmentError,
} from '../../core/api/appointment-errors';
import { AppUserDto } from '../../core/api/models/user.model';
import { NotificationService, ConfirmService } from '../../core/ui';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { ScheduleAvailabilityService } from '../../core/api/services/schedule-availability.service';
import { activeHoursColor, statusColor } from '../../shared/utils/status-colors';
import { hexToRgba } from '../../shared/utils/chart-config';
import { formAccess } from '../assistant/mascot/fill/descriptor';
import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import { appointmentSurface } from '../assistant/mascot/fill/surfaces/appointment.surface';

import { DayTime, dayTimeToLocalInput, isoToDayTime } from '../../shared/utils/day-time';
interface PatientOption {
  label: string;
  value: string;
  assignedNutritionistId?: string | null;
}

interface NutritionistOption {
  label: string;
  value: string;
}

/**
 * Fecha de una serie recurrente en la previsualización (P9). El nutricionista
 * puede quitarla (`included`) o moverla; una fecha movida ya no trae el
 * conflicto calculado: la valida el backend al confirmar.
 */
interface SeriesRow {
  startTime: string;
  endTime: string;
  conflict: AppointmentConflict | null;
  included: boolean;
  moved: boolean;
  editing: boolean;
}

/** Parámetros con los que se pidió la previsualización, para confirmar con los mismos. */
interface SeriesRequestBase {
  nutritionistId: string;
  patientId: string;
  typeId: string;
  /** Primera fecha de la regla: la misma de la previsualización. */
  startTime: string;
  recurrence: RecurrenceRequest;
  notes?: string;
}

/** Datos con los que se abre el diálogo. */
export interface AppointmentFormDialogData {
  nutritionistId?: string;
  startTime?: Date;
  patientId?: string;
  patientLabel?: string;
  /** Reagendar esta cita (solo esta). */
  appointment?: AppointmentDto;
  /** Editar esta cita y las siguientes de su serie (`seriesId` obligatorio). */
  followingOf?: AppointmentDto;
}

@Component({
  selector: 'app-appointment-form-dialog',
  standalone: true,
  imports: [TuiNotification, TuiBadge, 
    FormsModule,
    ReactiveFormsModule,
    TranslocoDirective,
    TuiTextarea,
    TuiDropdown,
    TuiComboBox,
    TuiDataListWrapper,
    TuiTextfield,
    TuiInputDate,
    TuiInputTime,
    TuiFilterByInputPipe,
    TuiLabel,
    TuiButton,
    TuiChevron,
    TuiCheckbox,
    TuiInputDateTime,
    TuiInput,
    TuiSelect,
    FullCalendarModule,
    RecurrenceEditor
  ],
  templateUrl: './appointment-form.dialog.html',
  styleUrls: ['./appointment-form.dialog.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AppointmentFormDialog implements OnInit, AfterViewInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly appointmentService = inject(AppointmentService);
  private readonly appointmentTypeService = inject(AppointmentTypeService);
  private readonly userRoleService = inject(UserTenantRoleService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly permissionsService = inject(PermissionsService);
  private readonly scheduleAvailability = inject(ScheduleAvailabilityService);

  private readonly searchSubject = new Subject<string>();

  readonly context = injectContext<TuiDialogContext<boolean, AppointmentFormDialogData>>();

  /** Cita existente cuando el diálogo se usa para reagendar. */
  readonly appointment = this.context.data?.appointment ?? null;

  readonly isRescheduleMode = computed(() => !!this.appointment);

  /** Cita desde la que se edita «esta y las siguientes» de su serie. */
  readonly followingOf = this.context.data?.followingOf?.seriesId ? this.context.data.followingOf : null;
  readonly isFollowingMode = !!this.followingOf;

  /**
   * Only staff may decide to schedule appointments in parallel. The backend
   * gates the flag by `MANAGE_APPOINTMENTS`; we also accept `STAFF` as a
   * fallback so the dialog still shows if the permission list is incomplete.
   */
  canManageAppointments = computed(() =>
    this.permissionsService.has('MANAGE_APPOINTMENTS') || this.authService.user()?.userType === 'STAFF'
  );

  patients = signal<PatientOption[]>([]);
  appointmentTypes = signal<{ label: string; value: string }[]>([]);
  nutritionists = signal<NutritionistOption[]>([]);
  patientsLoading = signal(false);
  saving = signal(false);
  error = signal('');

  selectedPatientRef = signal<PatientOption | null>(null);

  scheduleInfo = signal<string | null>(null);
  isHolidayDate = signal(false);
  isClosedDate = signal(false);
  availabilityLoaded = signal(false);

  isPatientContext = computed(() =>
    !!this.context.data?.patientId || !!this.context.data?.appointment || this.isFollowingMode
  );

  patientLabels = computed(() => this.patients().map(p => p.label));
  typeLabels = computed(() => this.appointmentTypes().map(t => t.label));

  patientValues = computed(() => this.patients().map(p => p.value));
  patientStringify = (value: string): string => value;

  typeValues = computed(() => this.appointmentTypes().map(t => t.value));
  typeStringify = (value: string): string => value;

  nutritionistValues = computed(() => this.nutritionists().map(n => n.value));
  nutritionistStringify = (value: string): string =>
    this.nutritionists().find(n => n.value === value)?.label ?? value;

  isFirstConsultation = signal(false);

  // ── Citas recurrentes (P9) ───────────────────────────────────────────────
  /** Opción «Repetir»: solo al crear, solo staff y solo con paciente registrado. */
  readonly canRepeat = computed(() =>
    !this.isRescheduleMode() && !this.isFollowingMode && this.canManageAppointments() && !this.isFirstConsultation()
  );
  repeat = signal(false);
  /** Se trabaja con una serie: al crear con «Repetir» o al editar «esta y las siguientes». */
  readonly seriesMode = computed(() => this.isFollowingMode || (this.repeat() && this.canRepeat()));
  /** Regla de repetición del editor. */
  readonly recurrence = signal<RecurrenceRequest>(defaultRecurrence('appointment'));
  /** Primera fecha de la serie: la fecha y hora del formulario. */
  readonly seriesStart = signal<Date | null>(null);
  /** Cargando la regla de la serie al editar «esta y las siguientes». */
  readonly loadingSeries = signal(false);

  seriesRows = signal<SeriesRow[] | null>(null);
  seriesLimit = signal<{ max: number; active: number } | null>(null);
  previewing = signal(false);
  private seriesBase: SeriesRequestBase | null = null;
  private seriesIdempotencyKey = '';

  readonly selectedSeriesCount = computed(() => (this.seriesRows() ?? []).filter(r => r.included).length);
  readonly seriesConflictCount = computed(() =>
    (this.seriesRows() ?? []).filter(r => r.included && r.conflict).length
  );
  /** Las citas activas del paciente más las elegidas superan el límite del centro. */
  readonly seriesOverLimit = computed(() => {
    const limit = this.seriesLimit();
    return !!limit && limit.active + this.selectedSeriesCount() > limit.max;
  });
  /** Crear una serie pide al menos 2 citas; editar «esta y las siguientes», 1. */
  readonly minSeriesCount = this.isFollowingMode ? 1 : 2;
  readonly canConfirmSeries = computed(() =>
    this.selectedSeriesCount() >= this.minSeriesCount && this.seriesConflictCount() === 0 && !this.seriesOverLimit()
  );

  constructor() {
    // Mientras el diálogo esté abierto, la mascota puede rellenarlo. Las
    // listas van por referencia: cuando rellena ya están cargadas.
    inject(MascotFillService).register(
      appointmentSurface({
        patients: () => this.patients(),
        nutritionists: () => this.nutritionists(),
        types: () => this.appointmentTypes(),
      }),
      formAccess(this.form)
    );

    // Cambiar la regla invalida las fechas calculadas.
    effect(() => {
      this.recurrence();
      untracked(() => {
        if (this.seriesRows()) this.clearSeries();
      });
    });
  }

  form = this.fb.group({
    patientId: [''],
    isFirstConsultation: [false],
    newPatientName: [''],
    nutritionistId: ['', Validators.required],
    typeId: ['', Validators.required],
    date: [null as TuiDay | null, Validators.required],
    time: [null as TuiTime | null, Validators.required],
    notes: [''],
    repeat: [false]
  });

  // ── Agenda del día (panel de la derecha) ─────────────────────────────────
  private calendarRef?: FullCalendarComponent;

  /**
   * El calendario se crea de forma diferida (sólo cuando `agendaReady()` pasa a
   * true). Al recibir la instancia se coloca en el día elegido, que es cuando
   * `getApi()` ya es seguro.
   */
  @ViewChild('agendaCalendar')
  set agendaCalendarRef(component: FullCalendarComponent | undefined) {
    this.calendarRef = component;
    if (component) {
      queueMicrotask(() => this.syncCalendarDate());
    }
  }

  /** Día y nutricionista del formulario, reflejados como señales para la vista. */
  agendaDate = signal<TuiDay | null>(null);
  agendaNutritionistId = signal('');
  agendaEvents = signal<EventSourceInput>([]);
  loadingAgenda = signal(false);

  /** El calendario sólo se pinta cuando hay día + nutricionista y horario cargado. */
  readonly agendaReady = computed(() =>
    this.availabilityLoaded() && !!this.agendaDate() && !!this.agendaNutritionistId()
  );


  /** Vista de un solo día, sin barra propia: manda el campo de fecha del formulario. */
  calendarOptions: CalendarOptions = {
    plugins: [timeGridPlugin, interactionPlugin],
    initialView: 'timeGridDay',
    headerToolbar: false,
    locales: [esLocale],
    locale: 'es',
    allDaySlot: false,
    slotEventOverlap: false,
    slotMinTime: '06:00:00',
    slotMaxTime: '22:00:00',
    firstDay: 1,
    height: 'auto',
    editable: false,
    selectable: false,
    nowIndicator: true,
    dateClick: (info: DateClickArg) => this.onAgendaSlotClick(info)
  };

  /** Hasta que la vista no está lista no se pinta/navega el calendario. */
  private viewReady = false;

  ngOnInit() {
    this.loadPatients('');
    this.loadAppointmentTypes();
    this.loadNutritionists();

    // Default nutritionist: the one passed in (current user for agenda), or
    // the patient's titular once a patient is picked.
    this.form.get('nutritionistId')?.setValue(this.context.data?.nutritionistId || this.authService.user()?.id || '');

    // Prefill the patient when the dialog is opened from the patient's cartera.
    if (this.context.data?.patientId && this.context.data?.patientLabel) {
      const option: PatientOption = {
        label: this.context.data.patientLabel,
        value: this.context.data.patientId
      };
      this.patients.update(list =>
        list.some(p => p.value === option.value) ? list : [option, ...list]
      );
      this.form.get('patientId')?.setValue(option.label);
      this.selectedPatientRef.set(option);
    }

    this.searchSubject
      .pipe(
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((term) => this.fetchPatients(term))
      )
      .subscribe((users) => {
        this.patients.set(this.mergePrefilled(users));
        this.patientsLoading.set(false);
      });

    this.scheduleAvailability.load().subscribe(() => {
      this.availabilityLoaded.set(true);
      this.updateScheduleInfo();
      if (this.viewReady) this.reloadDayAgenda();
    });

    // Subscribe to date changes to update schedule info
    this.form.get('date')?.valueChanges.subscribe(() => {
      this.updateScheduleInfo();
      if (this.viewReady) this.reloadDayAgenda();
    });

    // El panel de agenda sigue al nutricionista elegido.
    this.form.get('nutritionistId')?.valueChanges.subscribe(() => {
      if (this.viewReady) this.reloadDayAgenda();
    });

    this.form.get('repeat')?.valueChanges.subscribe((checked) => this.repeat.set(!!checked));

    // La primera fecha de la serie sigue a la fecha y hora del formulario.
    this.form.get('date')?.valueChanges.subscribe(() => this.updateSeriesStart());
    this.form.get('time')?.valueChanges.subscribe(() => this.updateSeriesStart());

    // Cualquier cambio en el formulario invalida la serie calculada: hay que
    // volver a previsualizar con los datos nuevos.
    this.form.valueChanges.subscribe(() => {
      if (this.seriesRows()) this.clearSeries();
    });

    this.form.get('isFirstConsultation')?.valueChanges.subscribe((checked) => {
      this.isFirstConsultation.set(!!checked);
      const patientControl = this.form.get('patientId');
      
      if (checked) {
        // First consultation: patientId is not required
        patientControl?.clearValidators();
        patientControl?.setValue('');
      } else {
        // Regular appointment: patientId is required
        patientControl?.setValidators([Validators.required]);
      }
      
      patientControl?.updateValueAndValidity();
      
      if (!checked) {
        this.form.get('newPatientName')?.setValue('');
      }
    });

    // Subscribe to patientId changes to track the selected patient object
    this.form.get('patientId')?.valueChanges.subscribe((value) => {
      if (!value) {
        this.selectedPatientRef.set(null);
        return;
      }
      const current = this.selectedPatientRef();
      if (current && current.label !== value) {
        // User edited the text without selecting from dropdown, invalidate
        this.selectedPatientRef.set(null);
      }
      const match = this.patients().find(p => p.label === value);
      if (match) {
        this.selectedPatientRef.set(match);
        // Preselect the patient's titular nutritionist (V45); staff can still
        // override it to cover a substitution.
        this.form.get('nutritionistId')?.setValue(
          match.assignedNutritionistId || this.context.data?.nutritionistId || this.authService.user()?.id || ''
        );
      }
    });

    if (this.context.data?.startTime) {
      const d = new Date(this.context.data.startTime);
      const day = TuiDay.fromLocalNativeDate(d);
      const time = TuiTime.fromLocalNativeDate(d);
      this.form.patchValue({ date: day, time });
    }

    // Reagendar (o editar «esta y las siguientes»): la cita existente manda.
    // El paciente queda fijo como contexto y el resto se precarga; al
    // reagendar, además, el nutricionista no se puede cambiar.
    const source = this.appointment ?? this.followingOf;
    if (source) {
      const appointment = source;

      if (!this.context.data?.patientId && appointment.patientId) {
        const option: PatientOption = {
          label: appointment.patientName ?? '',
          value: appointment.patientId
        };
        this.patients.update(list =>
          list.some(p => p.value === option.value) ? list : [option, ...list]
        );
        this.form.get('patientId')?.setValue(option.label);
        this.selectedPatientRef.set(option);
      }

      const start = new Date(appointment.startTime);
      this.form.patchValue({
        nutritionistId: appointment.nutritionistId,
        date: TuiDay.fromLocalNativeDate(start),
        time: TuiTime.fromLocalNativeDate(start),
        notes: appointment.notes ?? ''
      });
    }

    this.updateSeriesStart();
    if (this.followingOf) this.loadSeriesRule(this.followingOf);
  }

  private updateSeriesStart(): void {
    const day = this.form.get('date')?.value as TuiDay | null;
    const time = this.form.get('time')?.value as TuiTime | null;
    if (!day || !time) {
      this.seriesStart.set(null);
      return;
    }
    const start = day.toLocalNativeDate();
    start.setHours(time.hours, time.minutes, 0, 0);
    this.seriesStart.set(start);
  }

  /**
   * «Esta y las siguientes»: precarga la regla de la serie. Si terminaba tras
   * N citas, quedan las que no han pasado antes de esta.
   */
  private loadSeriesRule(appointment: AppointmentDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !appointment.seriesId) return;
    this.loadingSeries.set(true);
    this.appointmentService.getSeries(tenantId, appointment.seriesId).subscribe({
      next: (series) => {
        this.loadingSeries.set(false);
        const rule = recurrenceFromDto(series.recurrence);
        if (rule.endType === 'COUNT' && rule.count) {
          const from = new Date(appointment.startTime).getTime();
          const before = series.appointments.filter(a => new Date(a.startTime).getTime() < from).length;
          rule.count = remainingCount(rule.count, before);
        }
        this.recurrence.set(rule);
      },
      error: (err) => {
        this.loadingSeries.set(false);
        this.error.set(this.resolveCreateError(err));
      }
    });
  }

  ngAfterViewInit() {
    // La vista ya existe: primer pintado de la agenda del día.
    this.viewReady = true;
    this.reloadDayAgenda();
  }

  // ── Agenda del día ───────────────────────────────────────────────────────

  /** Refresca el panel: navega al día elegido y recarga las citas del nutricionista. */
  private reloadDayAgenda(): void {
    const day = (this.form.get('date')?.value as TuiDay | null) ?? null;
    const nutritionistId = (this.form.get('nutritionistId')?.value as string) || '';
    this.agendaDate.set(day);
    this.agendaNutritionistId.set(nutritionistId);

    if (!day) {
      this.agendaEvents.set([]);
      return;
    }

    const nativeDay = day.toLocalNativeDate();
    this.syncCalendarDate();

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !nutritionistId) {
      this.agendaEvents.set(this.buildAgendaBackground(day));
      return;
    }

    const start = new Date(nativeDay);
    start.setHours(0, 0, 0, 0);
    const end = new Date(nativeDay);
    end.setHours(23, 59, 59, 999);

    this.loadingAgenda.set(true);
    this.appointmentService
      .getByNutritionist(tenantId, nutritionistId, start.toISOString(), end.toISOString())
      .subscribe({
        next: (res) => {
          this.agendaEvents.set(this.buildAgendaEvents(res?.content ?? [], day));
          this.loadingAgenda.set(false);
        },
        error: () => {
          this.agendaEvents.set(this.buildAgendaBackground(day));
          this.loadingAgenda.set(false);
        }
      });
  }

  /** Clic en una franja del calendario: fija esa hora en el formulario. */
  private onAgendaSlotClick(info: DateClickArg): void {
    const day = this.agendaDate();
    if (!day) return;

    const dateStr = this.tuiDayToStr(day);
    if (this.scheduleAvailability.isHolidayCached(dateStr)) {
      this.notify.info(this.transloco.translate('appointments.holiday_closed_notice'));
      return;
    }

    const schedule = this.scheduleAvailability.getScheduleForDate(dateStr);
    if (!schedule) {
      this.notify.info(this.transloco.translate('appointments.day_closed_notice'));
      return;
    }

    const timeStr = `${String(info.date.getHours()).padStart(2, '0')}:${String(info.date.getMinutes()).padStart(2, '0')}`;
    const within = schedule.details.some(
      (d) => timeStr >= d.startTime.substring(0, 5) && timeStr < d.endTime.substring(0, 5)
    );
    if (!within) {
      this.notify.info(this.transloco.translate('appointments.outside_operating_hours'));
      return;
    }

    this.form.get('time')?.setValue(TuiTime.fromLocalNativeDate(info.date));
  }

  /** Coloca la vista del calendario en el día elegido, si ya existe la instancia. */
  private syncCalendarDate(): void {
    const day = this.agendaDate();
    if (!day) return;
    this.calendarRef?.getApi()?.gotoDate(day.toLocalNativeDate());
  }

  private buildAgendaEvents(appointments: AppointmentDto[], day: TuiDay): object[] {
    const events: object[] = this.buildAgendaBackground(day);

    appointments.forEach((a) => {
      const baseColor = a.typeColor || statusColor(a.status);
      events.push({
        id: a.id,
        title: a.patientName ?? this.transloco.translate('appointments.no_patient'),
        start: a.startTime,
        end: a.endTime,
        backgroundColor: hexToRgba(baseColor, 0.15),
        borderColor: baseColor,
        extendedProps: { status: a.status, typeName: a.typeName, typeColor: a.typeColor }
      });
    });

    return events;
  }

  /** Franjas de jornada activa (fondo verde tenue) para leer de un vistazo los huecos. */
  private buildAgendaBackground(day: TuiDay): object[] {
    const dateStr = this.tuiDayToStr(day);
    const schedule = this.scheduleAvailability.getScheduleForDate(dateStr);
    if (!schedule) return [];

    return schedule.details.map((detail) => ({
      start: `${dateStr}T${detail.startTime}`,
      end: `${dateStr}T${detail.endTime}`,
      display: 'background' as const,
      backgroundColor: hexToRgba(activeHoursColor(), 0.15)
    }));
  }

  private tuiDayToStr(day: TuiDay): string {
    return `${String(day.year).padStart(4, '0')}-${String(day.month + 1).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
  }

  private updateScheduleInfo() {
    const raw = this.form.get('date')?.value;
    if (!raw || !this.availabilityLoaded()) return;
    
    const day = raw as TuiDay;
    if (!day) return;
    
    const dateStr = `${String(day.year).padStart(4, '0')}-${String(day.month + 1).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;

    this.isHolidayDate.set(this.scheduleAvailability.isHolidayCached(dateStr));
    this.isClosedDate.set(false);
    this.scheduleInfo.set(null);

    if (this.isHolidayDate()) {
      return;
    }

    const formatted = this.scheduleAvailability.getFormattedSchedule(dateStr);
    if (formatted) {
      this.scheduleInfo.set(`Horario: ${formatted}`);
    } else {
      this.isClosedDate.set(true);
    }
  }

  ngOnDestroy() {
    this.searchSubject.complete();
  }

  onPatientSearch(value: string) {
    this.patientsLoading.set(true);
    this.searchSubject.next(value || '');
  }

  private fetchPatients(term: string): Observable<PatientOption[]> {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return of([]);
    return this.userRoleService
      .getUsersByTenantAndType(tenantId, 'PATIENT', {
        search: term || undefined,
        size: 50,
        // Solo pacientes activos en el desplegable de agendar.
        enabled: true
      })
      .pipe(
        map((users) =>
          (users.content || []).map((u: AppUserDto) => ({
            label: `${u.firstName} ${u.lastName}`,
            value: u.id,
            assignedNutritionistId: u.assignedNutritionistId ?? null
          }))
        )
      );
  }

  private loadNutritionists() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.userRoleService
      .getUsersByTenantAndType(tenantId, 'STAFF', { size: 100 })
      .subscribe({
        next: (res) => {
          const options = (res.content || [])
            .map((u) => ({
              label: `${u.firstName} ${u.lastName}`.trim(),
              value: u.id
            }))
            .sort((a, b) => a.label.localeCompare(b.label));
          this.nutritionists.set(options);
          
          const current = this.form.get("nutritionistId")?.value;
          if (current) this.form.get("nutritionistId")?.setValue(current);
        }
      });
  }

  private loadPatients(term: string) {
    this.fetchPatients(term).subscribe((users) => this.patients.set(this.mergePrefilled(users)));
  }

  /** Keeps the patient passed in via the dialog data visible even if a later search drops it. */
  private mergePrefilled(users: PatientOption[]): PatientOption[] {
    const data = this.context.data;
    if (!data?.patientId || !data?.patientLabel) return users;

    const prefilled: PatientOption = { label: data.patientLabel, value: data.patientId };
    return users.some(u => u.value === prefilled.value) ? users : [prefilled, ...users];
  }

  private loadAppointmentTypes() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.appointmentTypeService.getAll(tenantId).subscribe({
      next: (types) => {
        const rawTypes = types || [];
        const mapped = rawTypes.map((t) => ({
          label: `${t.name} (${t.durationMinutes} min)`,
          value: t.id
        }));
        this.appointmentTypes.set(mapped);

        const source = this.appointment ?? this.followingOf;
        if (source) {
          // En reagendar manda el tipo de la cita existente; si ya no existe,
          // se cae al tipo por defecto para dejar el formulario utilizable.
          const matchingType = mapped.find(t => t.value === source.typeId);
          if (matchingType) {
            this.form.get('typeId')?.setValue(matchingType.label);
          } else if (mapped.length > 0) {
            const defaultType = rawTypes.find(t => t.isDefault) ?? rawTypes[0];
            const fallback = mapped[rawTypes.indexOf(defaultType)];
            this.form.get('typeId')?.setValue(fallback?.label ?? '');
          }
          return;
        }

        if (mapped.length > 0 && !this.form.get("typeId")?.value) {
          const defaultType = rawTypes.find(t => t.isDefault);
          const fallbackIndex = defaultType ? rawTypes.indexOf(defaultType) : 0;
          this.form.get("typeId")?.setValue(mapped[fallbackIndex].label);
        }
      }
    });
  }

  submit() {
    if (this.form.invalid) return;

    const tenantId = this.tenantCtx.currentTenantId();
    const user = this.authService.user();
    if (!tenantId || !user) return;

    const raw = this.form.getRawValue();
    const day = raw.date as TuiDay | null;
    const time = raw.time as TuiTime | null;
    
    if (!day || !time) return;

    // Build local datetime string for validation
    const dateStr = `${String(day.year).padStart(4, '0')}-${String(day.month + 1).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
    const timeStr = `${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}`;
    const localDatetimeStr = `${dateStr}T${timeStr}`;

    const validationError = this.scheduleAvailability.validateAppointmentTime(localDatetimeStr);
    if (validationError) {
      this.error.set(validationError);
      return;
    }

    const selectedPatient = this.selectedPatientRef();
    const selectedType = this.appointmentTypes().find(t => t.label === raw.typeId);

    if (!selectedType) {
      this.error.set('Por favor, selecciona un tipo válido de la lista.');
      return;
    }

    const nutritionistId = raw.nutritionistId || undefined;
    if (!nutritionistId) {
      this.error.set(this.transloco.translate('appointments.nutritionist_required'));
      return;
    }

    // Convert date and time to ISO string for API
    const startDate = day.toLocalNativeDate();
    startDate.setHours(time.hours, time.minutes, 0, 0);

    // Reagendar: la cita ya existe; solo cambian fecha/hora, tipo y notas.
    if (this.isRescheduleMode() && this.appointment) {
      this.executeReschedule(tenantId, {
        startTime: startDate.toISOString(),
        typeId: selectedType.value,
        notes: raw.notes || undefined
      });
      return;
    }

    const isFirstConsultation = !!raw.isFirstConsultation;
    const newPatientName = (raw.newPatientName || '').trim();

    if (this.seriesMode()) {
      const patientId = this.followingOf?.patientId ?? selectedPatient?.value;
      if (!patientId) {
        this.error.set(this.transloco.translate('appointments.patient_required'));
        return;
      }
      const invalid = validateRecurrence(this.recurrence(), startDate, 'appointment');
      if (invalid) {
        this.error.set(this.transloco.translate(invalid, { max: 52, min: 2 }));
        return;
      }
      const recurrence = toRecurrenceRequest(this.recurrence(), startDate);
      this.seriesBase = {
        nutritionistId,
        patientId,
        typeId: selectedType.value,
        startTime: startDate.toISOString(),
        recurrence,
        notes: raw.notes || undefined,
      };
      this.previewSeries(tenantId, {
        nutritionistId,
        patientId,
        typeId: selectedType.value,
        startTime: startDate.toISOString(),
        recurrence,
        editingAppointmentId: this.followingOf?.id ?? null,
      });
      return;
    }

    if (isFirstConsultation && !newPatientName) {
      this.error.set(this.transloco.translate('appointments.new_patient_name_required'));
      return;
    }

    // Validate patient is selected when not a first consultation
    if (!isFirstConsultation && !selectedPatient) {
      this.error.set(this.transloco.translate('appointments.patient_required'));
      return;
    }

    const request: CreateAppointmentRequest = {
      nutritionistId,
      typeId: selectedType.value,
      startTime: startDate.toISOString(),
      notes: raw.notes || undefined
    };
    if (isFirstConsultation) {
      request.patientName = newPatientName;
    } else if (selectedPatient?.value) {
      request.patientId = selectedPatient.value;
    }

    this.executeCreate(tenantId, request);
  }

  // ── Citas recurrentes (P9) ───────────────────────────────────────────────

  private previewSeries(tenantId: string, request: AppointmentSeriesPreviewRequest): void {
    this.previewing.set(true);
    this.error.set('');
    this.appointmentService.previewSeries(tenantId, request).subscribe({
      next: (preview) => {
        this.previewing.set(false);
        this.seriesIdempotencyKey = crypto.randomUUID();
        this.seriesLimit.set({ max: preview.maxActiveAppointments, active: preview.activeAppointments });
        this.seriesRows.set(preview.occurrences.map(o => ({
          startTime: o.startTime,
          endTime: o.endTime,
          conflict: o.conflict,
          // Las fechas que chocan empiezan fuera: el nutricionista decide si moverlas.
          included: !o.conflict,
          moved: false,
          editing: false,
        })));
      },
      error: (err) => {
        this.previewing.set(false);
        this.error.set(this.resolveCreateError(err));
      }
    });
  }

  private clearSeries(): void {
    this.seriesRows.set(null);
    this.seriesLimit.set(null);
    this.seriesBase = null;
  }

  toggleSeriesRow(index: number): void {
    this.seriesRows.update(rows => rows?.map((r, i) => i === index ? { ...r, included: !r.included } : r) ?? null);
  }

  editSeriesRow(index: number): void {
    this.seriesRows.update(rows => rows?.map((r, i) => i === index ? { ...r, editing: true } : r) ?? null);
  }

  /** Mueve una fecha conservando la duración. Ya no lleva conflicto calculado. */
  moveSeriesRow(index: number, localValue: string): void {
    if (!localValue) return;
    const start = new Date(localValue);
    if (Number.isNaN(start.getTime())) return;
    this.seriesRows.update(rows => rows?.map((r, i) => {
      if (i !== index) return r;
      const duration = new Date(r.endTime).getTime() - new Date(r.startTime).getTime();
      return {
        ...r,
        startTime: start.toISOString(),
        endTime: new Date(start.getTime() + duration).toISOString(),
        conflict: null,
        included: true,
        moved: true,
        editing: false,
      };
    }) ?? null);
  }

  private readonly seriesDayTimes = new Map<string, DayTime>();

  /**
   * Valor de `tuiInputDateTime` para una fecha de la serie. Se guarda por instante:
   * un array nuevo en cada ciclo haría que ngModel reescribiera lo que se teclea.
   */
  seriesDayTime(iso: string): DayTime {
    let value = this.seriesDayTimes.get(iso);
    if (!value) {
      value = isoToDayTime(iso);
      this.seriesDayTimes.set(iso, value);
    }
    return value;
  }

  /** Mueve la fecha en cuanto el campo tiene fecha y hora completas. */
  moveSeriesRowTo(index: number, value: DayTime | null): void {
    this.moveSeriesRow(index, dayTimeToLocalInput(value));
  }

  formatSeriesDate(iso: string): string {
    return new Date(iso).toLocaleString(currentDateLocale(), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  conflictLabel(conflict: AppointmentConflict): string {
    return this.transloco.translate(`appointments.series_conflict_${conflict.toLowerCase()}`);
  }

  confirmSeries(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const base = this.seriesBase;
    const rows = this.seriesRows();
    if (!tenantId || !base || !rows || !this.canConfirmSeries()) return;

    this.saving.set(true);
    this.error.set('');
    const occurrences = rows
      .filter(r => r.included)
      .map(r => ({ startTime: r.startTime, endTime: r.endTime }));

    const following = this.followingOf;
    const request$ = following
      ? this.appointmentService.updateFollowing(tenantId, following.id, {
          nutritionistId: base.nutritionistId,
          typeId: base.typeId,
          startTime: base.startTime,
          recurrence: base.recurrence,
          notes: base.notes,
          occurrences,
        })
      : this.appointmentService.createSeries(tenantId, { ...base, occurrences }, this.seriesIdempotencyKey);

    request$.subscribe({
      next: () => {
        this.notify.success(
          following
            ? this.transloco.translate('appointments.series_update_success', { n: occurrences.length })
            : this.transloco.translate('appointments.series_create_success', { n: occurrences.length }),
          this.transloco.translate('common.success')
        );
        this.context.$implicit.next(true);
        this.context.$implicit.complete();
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(this.resolveCreateError(err));
      }
    });
  }

  /**
   * Creates the appointment. When it clashes with another one of the same
   * nutritionist, staff can confirm and retry once with `allowOverlap: true`.
   * Patients never see this option (backend ignores the flag for them).
   */
  private executeCreate(tenantId: string, request: CreateAppointmentRequest, allowOverlap = false): void {
    this.saving.set(true);
    this.error.set('');

    const payload: CreateAppointmentRequest = allowOverlap ? { ...request, allowOverlap: true } : request;

    this.appointmentService.create(tenantId, payload).subscribe({
      next: () => {
        this.notify.success(
          this.transloco.translate('appointments.create_success'),
          this.transloco.translate('common.success')
        );
        this.context.$implicit.next(true);
        this.context.$implicit.complete();
      },
      error: (err) => {
        this.saving.set(false);

        if (allowOverlap || !isOverlapConflict(err) || !this.canManageAppointments()) {
          this.error.set(this.resolveCreateError(err));
          return;
        }

        this.confirm.confirm({
          label: this.transloco.translate('appointments.overlap_confirm_title'),
          content: this.transloco.translate('appointments.overlap_confirm'),
          yes: this.transloco.translate('appointments.overlap_confirm_yes'),
          no: this.transloco.translate('common.cancel'),
        }).subscribe((confirmed) => {
          if (confirmed) {
            this.executeCreate(tenantId, request, true);
          } else {
            this.error.set(this.resolveCreateError(err));
          }
        });
      }
    });
  }

  /**
   * Cualquier `409` es un dead-end salvo el solape, que se ofrece resolver
   * agendando en paralelo (la clasificación vive en `appointment-errors.ts`
   * para que el widget del panel y este diálogo no puedan divergir).
   */
  private resolveCreateError(err: ApiErrorLike | null | undefined): string {
    return resolveAppointmentError(err, 'appointments.create_error', (key) =>
      this.transloco.translate(key)
    );
  }

  /**
   * Reagenda la cita existente. Cuando el nuevo horario solapa con otra cita
   * del mismo nutricionista, el staff puede confirmar y reintentar una vez con
   * `allowOverlap: true`, igual que al crear.
   */
  private executeReschedule(tenantId: string, request: RescheduleAppointmentRequest, allowOverlap = false): void {
    const appointment = this.appointment;
    if (!appointment) return;

    this.saving.set(true);
    this.error.set('');

    const payload: RescheduleAppointmentRequest = allowOverlap ? { ...request, allowOverlap: true } : request;

    this.appointmentService.reschedule(tenantId, appointment.id, payload).subscribe({
      next: () => {
        this.notify.success(
          this.transloco.translate('appointments.reschedule_success'),
          this.transloco.translate('common.success')
        );
        this.context.$implicit.next(true);
        this.context.$implicit.complete();
      },
      error: (err) => {
        this.saving.set(false);

        if (allowOverlap || !isOverlapConflict(err) || !this.canManageAppointments()) {
          this.error.set(this.resolveRescheduleError(err));
          return;
        }

        this.confirm.confirm({
          label: this.transloco.translate('appointments.overlap_confirm_title'),
          content: this.transloco.translate('appointments.overlap_confirm'),
          yes: this.transloco.translate('appointments.overlap_confirm_yes'),
          no: this.transloco.translate('common.cancel'),
        }).subscribe((confirmed) => {
          if (confirmed) {
            this.executeReschedule(tenantId, request, true);
          } else {
            this.error.set(this.resolveRescheduleError(err));
          }
        });
      }
    });
  }

  private resolveRescheduleError(err: ApiErrorLike | null | undefined): string {
    return resolveAppointmentError(err, 'appointments.reschedule_error', (key) =>
      this.transloco.translate(key)
    );
  }
}
