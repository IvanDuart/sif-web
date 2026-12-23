import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import type { MascotAction } from '../assistant/mascot/fill/descriptor';
import { APPOINTMENT_STATUS_OPENER } from '../assistant/mascot/fill/surfaces/appointment-status.surface';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ThemeService } from '../../core/branding/theme.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { FullCalendarComponent, FullCalendarModule } from '@fullcalendar/angular';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin, { DateClickArg } from '@fullcalendar/interaction';
import esLocale from '@fullcalendar/core/locales/es';
import type {
  CalendarOptions,
  DatesSetArg,
  EventClickArg,
  EventContentArg,
  EventMountArg,
  EventSourceInput,
} from '@fullcalendar/core';
import { EMPTY, Observable, expand, forkJoin, map, of, reduce } from 'rxjs';
import { SkeletonComponent } from 'boneyard-js/angular';

import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import { AppointmentService } from '../../core/api/services/appointment.api';
import {
  AppointmentDto,
  AppointmentStatus,
} from '../../core/api/models/appointment.model';
import { AppointmentFormDialog } from './appointment-form.dialog';
import { AppointmentActionDialog } from './appointment-action.dialog';
import { CreateEntryDialog, CreateEntryDialogData, CreateEntryResult } from './create-entry.dialog';
import { CalendarNoteDetailDialog, CalendarNoteDetailData } from './calendar-note-detail.dialog';
import { WaitlistDialog } from './waitlist/waitlist.dialog';
import { CalendarNoteService } from '../../core/api/services/calendar-note.api';
import { NotificationStreamService } from '../../core/api/services/notification-stream.service';
import { CalendarNoteDto } from '../../core/api/models/calendar-note.model';
import { clipToRange, isPointInTime, noteColor } from '../../shared/utils/calendar-notes';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { currentDateLocale } from '../../shared/utils/date';
import { AppointmentStatusChange, AppointmentStatusChangeService } from '../../shared/appointments/appointment-status-change';
import { canClose } from '../../shared/appointments/appointment-rules';
import {
  activeHoursColor,
  closedColor,
  holidayColor,
  statusColor,
} from '../../shared/utils/status-colors';
import { hexToRgba } from '../../shared/utils/chart-config';
import { ModalService, NotificationService } from '../../core/ui';
import { TuiButton, TuiDropdown, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiAvatar, TuiChevron, TuiChip, TuiDataListWrapper, TuiSegmented, TuiSelect } from '@taiga-ui/kit';
import { UserTenantRoleService } from '../../core/api/services/user-tenant-role.api';
import type { Page } from '../../core/api/models/page.model';
import { ScheduleAvailabilityService } from '../../core/api/services/schedule-availability.service';

/** Vistas soportadas, en el orden del conmutador Día/Semana/Mes. */
type AgendaViewType = 'timeGridDay' | 'timeGridWeek' | 'dayGridMonth';

const VIEW_ORDER: readonly AgendaViewType[] = ['timeGridDay', 'timeGridWeek', 'dayGridMonth'];

/** La vista elegida se recuerda mientras dure la pestaña (requisito de rediseño). */
const VIEW_STORAGE_KEY = 'appointments:view';

/** Clase CSS por estado para que la agenda distinga la cita propuesta, etc. */
const STATUS_CLASS: Partial<Record<AppointmentStatus, string>> = {
  PROPOSED: 'fc-event--proposed',
  CANCELLED: 'fc-event--cancelled',
  COMPLETED: 'fc-event--completed',
  NO_SHOW: 'fc-event--no-show',
};

/**
 * Vista previa/actual con el viewport del momento, o la última elegida por el
 * usuario en esta pestaña. En móvil la semana es inusable, así que se fuerza el
 * día aunque la preferencia guardada sea otra.
 */
function resolveInitialView(): AgendaViewType {
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
  const stored =
    typeof sessionStorage === 'undefined'
      ? null
      : (sessionStorage.getItem(VIEW_STORAGE_KEY) as AgendaViewType | null);

  if (stored && VIEW_ORDER.includes(stored)) {
    return isMobile ? 'timeGridDay' : stored;
  }
  return isMobile ? 'timeGridDay' : 'timeGridWeek';
}

function persistView(view: AgendaViewType): void {
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.setItem(VIEW_STORAGE_KEY, view);
  }
}

/**
 * Capas superpuestas de la agenda.
 *
 * Una cita y un bloqueo a la misma hora compiten por el mismo espacio —es
 * justo el caso que el bloqueo describe—, así que se puede apagar cada capa
 * para mirar una sola cosa. Es un filtro de visualización: no cambia nada del
 * dato ni de lo que el backend valida al agendar.
 */
interface AgendaLayers {
  appointments: boolean;
  reminders: boolean;
  blocks: boolean;
}

const ALL_LAYERS_VISIBLE: AgendaLayers = { appointments: true, reminders: true, blocks: true };

/** Igual que la vista, la elección dura lo que dure la pestaña. */
const LAYERS_STORAGE_KEY = 'appointments:layers';

/**
 * De quién es la agenda que se mira: la propia, la de todo el centro o la de
 * un profesional concreto (su id). Solo quien administra el centro puede salir
 * de la propia; para el resto siempre es `me`.
 */
type AgendaScope = 'me' | 'all' | string;

const SCOPE_STORAGE_KEY = 'appointments:scope';

interface StaffOption {
  id: string;
  label: string;
}

function resolveInitialLayers(): AgendaLayers {
  if (typeof sessionStorage === 'undefined') return { ...ALL_LAYERS_VISIBLE };
  try {
    const stored = sessionStorage.getItem(LAYERS_STORAGE_KEY);
    if (!stored) return { ...ALL_LAYERS_VISIBLE };
    const parsed = JSON.parse(stored) as Partial<AgendaLayers>;
    return {
      appointments: parsed.appointments !== false,
      reminders: parsed.reminders !== false,
      blocks: parsed.blocks !== false,
    };
  } catch {
    // Un valor corrupto no puede dejar la agenda en blanco.
    return { ...ALL_LAYERS_VISIBLE };
  }
}

function persistLayers(layers: AgendaLayers): void {
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.setItem(LAYERS_STORAGE_KEY, JSON.stringify(layers));
  }
}

/**
 * Fila del buscador de la cabecera: un paciente con cita pendiente en la
 * agenda propia. Se agrupa por paciente y se queda con la cita más próxima.
 */
interface PatientOption {
  /** `patientId`, o el nombre libre en las citas sin paciente registrado. */
  key: string;
  label: string;
  initials: string;
  /** Inicio de la próxima cita, al que salta la agenda al elegirlo. */
  nextStart: string;
  /** Citas pendientes que le quedan (incluida la próxima). */
  upcomingCount: number;
}

/** Estados que cuentan como «cita pendiente» para el buscador. */
const UPCOMING_STATUSES: readonly AppointmentStatus[] = ['SCHEDULED', 'PROPOSED'];

/** Cuánto hacia delante mira el buscador. */
const UPCOMING_HORIZON_MONTHS = 12;

/** Tamaño de página al traer las citas pendientes (se recorren todas las páginas). */
const UPCOMING_PAGE_SIZE = 100;

/** Tope de páginas por si el backend devolviera un rango desmesurado. */
const UPCOMING_MAX_PAGES = 10;

const MAX_SEARCH_RESULTS = 8;

/** Minúsculas y sin tildes, para que «maria» encuentre a «María». */
function normalizeForSearch(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}

@Component({
  selector: 'app-appointments-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [
    FullCalendarModule,
    FormsModule,
    TranslocoDirective,
    SkeletonComponent,
    TuiAvatar,
    TuiButton,
    TuiChip,
    TuiInput,
    TuiSegmented,
    TuiTextfield,
    TuiSelect,
    TuiChevron,
    TuiDropdown,
    TuiDataListWrapper,
    TuiLabel,
  ],
  templateUrl: './appointments.page.html',
})
export default class AppointmentsPage implements OnInit, OnDestroy {
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly appointmentService = inject(AppointmentService);
  private readonly modal = inject(ModalService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  private readonly theme = inject(ThemeService);
  private readonly route = inject(ActivatedRoute);
  private readonly scheduleAvailability = inject(ScheduleAvailabilityService);
  private readonly calendarNoteService = inject(CalendarNoteService);
  private readonly permissions = inject(PermissionsService);
  private readonly notificationStream = inject(NotificationStreamService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly userRoleService = inject(UserTenantRoleService);

  @ViewChild('calendar') calendarComponent?: FullCalendarComponent;
  @ViewChild('patientSearchBox') patientSearchBox?: ElementRef<HTMLElement>;

  canViewAppointments = computed(() => this.tenantCtx.hasPermission('VIEW_APPOINTMENTS'));
  currentUserId = computed(() => this.authService.user()?.id || '');

  /**
   * Las notas de calendario son privadas de su autor y esta agenda siempre
   * muestra la del usuario conectado, así que basta con el permiso: no existe
   * forma de ver —ni de pedir— el calendario personal de otro profesional.
   */
  canViewNotes = computed(() => this.permissions.has('VIEW_CALENDAR_NOTES'));
  canManageNotes = computed(() => this.permissions.has('MANAGE_CALENDAR_NOTES'));
  /** Lista de espera (P10): solo el staff que gestiona citas. */
  canManageAppointments = computed(() => this.permissions.has('MANAGE_APPOINTMENTS'));

  /**
   * Ver la agenda de otros profesionales o la del centro entero es cosa de
   * quien administra el centro. El backend deja leer la de cualquiera con
   * `VIEW_APPOINTMENTS`; aquí se decide quién ve el selector.
   */
  canViewCentreAgenda = computed(() => this.permissions.has('MANAGE_TENANT'));

  readonly staff = signal<StaffOption[]>([]);
  readonly agendaScope = signal<AgendaScope>(this.resolveInitialScope());

  /** Valores del selector, en orden: la propia, el centro y cada profesional. */
  readonly scopeOptions = computed<AgendaScope[]>(() => [
    'me',
    'all',
    ...this.staff().map(s => s.id).filter(id => id !== this.currentUserId()),
  ]);

  readonly scopeStringify = (scope: AgendaScope): string => {
    if (scope === 'me') return this.transloco.translate('appointments.scope_me');
    if (scope === 'all') return this.transloco.translate('appointments.scope_all');
    return this.staffName(scope);
  };

  /** Nombre del profesional elegido, o vacío si la agenda es la propia o la del centro. */
  readonly scopeName = computed(() => {
    const scope = this.agendaScope();
    return scope === 'me' || scope === 'all' ? '' : this.staffName(scope);
  });

  /** Las notas y bloqueos son privados de su autor: solo encajan en la agenda propia. */
  readonly isOwnAgenda = computed(() => this.agendaScope() === 'me');

  /** Ids cuyas citas se piden. En «todo el centro», todos los profesionales. */
  private readonly scopeIds = computed<string[]>(() => {
    const scope = this.agendaScope();
    const me = this.currentUserId();
    if (scope === 'me') return me ? [me] : [];
    if (scope === 'all') {
      const ids = new Set(this.staff().map(s => s.id));
      if (me) ids.add(me);
      return [...ids];
    }
    return [scope];
  });

  todayAppointments = signal<AppointmentDto[]>([]);
  weekAppointments = signal<AppointmentDto[]>([]);
  weekNotes = signal<CalendarNoteDto[]>([]);

  // ── Buscador de pacientes ──────────────────────────────────────────────

  readonly patientQuery = signal('');
  readonly patientSearchOpen = signal(false);

  /**
   * Citas pendientes (`SCHEDULED`/`PROPOSED`) de la agenda propia desde ahora.
   * `null` mientras no se han pedido: se cargan al usar el buscador por primera
   * vez y se invalidan cuando la agenda cambia.
   */
  private readonly upcomingAppointments = signal<AppointmentDto[] | null>(null);
  readonly searchingPatients = signal(false);

  /** Un paciente por fila, con su próxima cita; ordenados por cercanía. */
  private readonly upcomingPatients = computed<PatientOption[]>(() => {
    const byPatient = new Map<string, PatientOption>();
    for (const a of this.upcomingAppointments() ?? []) {
      const label = a.patientName?.trim();
      if (!label) continue;
      const key = a.patientId || `name:${normalizeForSearch(label)}`;
      const existing = byPatient.get(key);
      if (existing) {
        existing.upcomingCount++;
        if (a.startTime < existing.nextStart) existing.nextStart = a.startTime;
        continue;
      }
      byPatient.set(key, {
        key,
        label,
        initials: this.getInitials(label),
        nextStart: a.startTime,
        upcomingCount: 1,
      });
    }
    return [...byPatient.values()].sort(
      (x, y) => new Date(x.nextStart).getTime() - new Date(y.nextStart).getTime()
    );
  });

  /** Coincidencia por cada palabra escrita, en cualquier orden («garcia maria»). */
  readonly patientResults = computed<PatientOption[]>(() => {
    const words = normalizeForSearch(this.patientQuery()).split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    return this.upcomingPatients()
      .filter(p => {
        const name = normalizeForSearch(p.label);
        return words.every(w => name.includes(w));
      })
      .slice(0, MAX_SEARCH_RESULTS);
  });

  // ── Capas visibles ─────────────────────────────────────────────────────

  layers = signal<AgendaLayers>(resolveInitialLayers());

  /**
   * Cuántos elementos tiene cada capa en el rango visible.
   *
   * Van en el propio filtro para que apagar una capa no la haga desaparecer
   * del todo: el contador sigue diciendo qué hay escondido.
   */
  layerCounts = computed(() => {
    const notes = this.weekNotes();
    return {
      appointments: this.weekAppointments().length,
      reminders: notes.filter(n => n.type === 'REMINDER').length,
      blocks: notes.filter(n => n.type === 'TIME_BLOCK').length,
    };
  });

  /** Con todo apagado el calendario queda vacío sin explicar por qué. */
  allLayersHidden = computed(() => {
    const { appointments, reminders, blocks } = this.layers();
    return !appointments && (!this.canViewNotes() || (!reminders && !blocks));
  });

  toggleLayer(layer: keyof AgendaLayers) {
    const next = { ...this.layers(), [layer]: !this.layers()[layer] };
    this.layers.set(next);
    persistLayers(next);
    this.buildCalendarEvents();
  }

  showAllLayers() {
    this.layers.set({ ...ALL_LAYERS_VISIBLE });
    persistLayers(ALL_LAYERS_VISIBLE);
    this.buildCalendarEvents();
  }
  loadingToday = signal(false);
  loadingWeek = signal(false);
  private readonly statusChange = inject(AppointmentStatusChangeService);
  todayScheduleText = signal('');

  /** Etiqueta del periodo visible ("21 – 26 de septiembre de 2026"). */
  rangeLabel = signal('');

  /** Vista recordada en la pestaña (o la que corresponde al viewport). */
  private readonly initialViewType = resolveInitialView();
  viewIndex = signal(VIEW_ORDER.indexOf(this.initialViewType));
  private readonly currentView = signal<AgendaViewType>(this.initialViewType);

  todayStart = '';
  todayEnd = '';
  weekStart = '';
  weekEnd = '';

  protected readonly canClose = canClose;
  protected readonly statusColor = statusColor;

  calendarOptions: CalendarOptions = {
    plugins: [dayGridPlugin, timeGridPlugin, interactionPlugin],
    initialView: this.initialViewType,
    // Los controles son propios (stepper + conmutador de vista), así que la
    // barra nativa de FullCalendar se oculta.
    headerToolbar: false,
    locales: [esLocale],
    locale: 'es',
    // La banda superior es donde van las entradas de "todo el día" (una
    // ausencia, unas vacaciones). Las citas siempre tienen hora, así que la
    // banda solo aparece poblada cuando hay notas que lo justifiquen.
    allDaySlot: true,
    // Overlapping appointments render as side-by-side columns so staff can spot
    // the intentional clash (the backend now allows it for nutritionists).
    slotEventOverlap: false,
    slotMinTime: '06:00:00',
    slotMaxTime: '22:00:00',
    height: 'auto',
    firstDay: 1,
    editable: false,
    selectable: false,
    dayMaxEvents: 4,
    // Pulsar la cabecera de un día abre ese día: en la semana con solapes (y
    // sobre todo en móvil, sin hover) es la vía rápida para leer los nombres.
    navLinks: true,
    // Por defecto FullCalendar abriría `dayGridDay` (sin horas): se fuerza el
    // día con franjas horarias, que es la vista de día de la agenda.
    navLinkDayClick: (date: Date) => {
      const api = this.calendarComponent?.getApi();
      if (!api) return;
      api.gotoDate(date);
      api.changeView('timeGridDay');
    },
    dateClick: (info: DateClickArg) => {
      this.handleDateClick(info);
    },
    eventClick: (info: EventClickArg) => {
      this.handleEventClick(info);
    },
    eventContent: (arg) => this.renderAppointmentContent(arg),
    eventDidMount: (arg) => this.decorateAppointmentEvent(arg),
    datesSet: (info: DatesSetArg) => {
      this.onDatesSet(info);
    },
    dayCellClassNames: (arg) => {
      const dateStr = this.toLocalDateStr(arg.date);
      const isHoliday = this.scheduleAvailability.isHolidayCached(dateStr);
      if (isHoliday) return ['fc-day--holiday'];
      if (!this.scheduleAvailability.getScheduleForDate(dateStr)) return ['fc-day--closed'];
      return [];
    }
  };
  calendarEvents = signal<EventSourceInput>([]);

  private isMobileView = typeof window !== 'undefined' && window.innerWidth < 768;
  private resizeTimeout?: ReturnType<typeof setTimeout>;

  @HostListener('window:resize')
  onWindowResize() {
    clearTimeout(this.resizeTimeout);
    this.resizeTimeout = setTimeout(() => this.applyResponsiveCalendarView(), 150);
  }

  private applyResponsiveCalendarView() {
    const isMobile = window.innerWidth < 768;
    if (isMobile === this.isMobileView) return;
    this.isMobileView = isMobile;

    const api = this.calendarComponent?.getApi();
    if (!api) return;

    // En móvil solo el día es usable; al volver a escritorio se recupera la
    // vista que el usuario tenía antes si no era ya el día.
    if (isMobile) {
      api.changeView('timeGridDay');
    } else if (api.view.type === 'timeGridDay') {
      api.changeView(this.currentView() === 'timeGridDay' ? 'timeGridWeek' : this.currentView());
    }
  }

  constructor() {
    const fillService = inject(MascotFillService);

    // Los colores de las citas salen de variables CSS que cambian con el tema:
    // al alternarlo hay que volver a pintar los eventos.
    let firstScheme = true;
    effect(() => {
      this.theme.colorScheme();
      if (firstScheme) { firstScheme = false; return; }
      untracked(() => this.buildCalendarEvents());
    });

    // Qué está mirando la persona en la agenda: lo que el modelo necesita para
    // entender «el martes» o «la semana que viene».
    fillService.registerOpener(APPOINTMENT_STATUS_OPENER);
    fillService.provideExtras('agenda', () => ({
      view: this.currentView(),
      range: this.rangeLabel(),
      // En fecha local: el ISO es UTC y en España la semana empezaría el domingo.
      // `to` es el último día que se ve (el `end` de FullCalendar es exclusivo).
      from: this.weekStart ? this.toLocalDateStr(new Date(this.weekStart)) : null,
      to: this.weekEnd ? this.toLocalDateStr(new Date(new Date(this.weekEnd).getTime() - 1)) : null,
    }));

    // Navegación del calendario sin adivinar botones: la mascota los pulsa, pero
    // la acción existe igual para que el modelo sepa qué puede ofrecer.
    const actions: MascotAction[] = [
      {
        id: 'agenda_today',
        description: 'Lleva el calendario de la agenda al día de hoy.',
        selector: '[data-mascot-point="agenda-today"]',
        run: () => {
          this.goToToday();
          return { ok: true };
        },
      },
      {
        id: 'agenda_prev',
        description: 'Retrocede al periodo anterior en el calendario de la agenda.',
        selector: '[data-mascot-point="agenda-prev"]',
        run: () => {
          this.navigate(-1);
          return { ok: true };
        },
      },
      {
        id: 'agenda_next',
        description: 'Avanza al periodo siguiente en el calendario de la agenda.',
        selector: '[data-mascot-point="agenda-next"]',
        run: () => {
          this.navigate(1);
          return { ok: true };
        },
      },
    ];
    for (const action of actions) fillService.registerAction(action);
  }

  ngOnInit() {
    this.computeDateRanges();
    this.loadStaff();
    if (this.canViewAppointments() && this.currentUserId()) {
      this.loadTodayAppointments();
    }

    this.scheduleAvailability.load().subscribe(() => {
      this.scheduleAvailability.loadAll().subscribe(() => {
        this.updateTodayScheduleText();
        if (this.weekStart) {
          this.loadWeekAppointments();
        }
      });
    });

    this.listenToRemoteChanges();

    this.route.queryParams.subscribe(params => {
      const dateParam = params['date'];
      if (dateParam) {
        setTimeout(() => {
          if (this.calendarComponent) {
            const api = this.calendarComponent.getApi();
            api.gotoDate(dateParam);
            api.changeView('timeGridDay');
          }
        }, 300);
      }
    });
  }

  ngOnDestroy() {
    clearTimeout(this.resizeTimeout);
  }

  /**
   * La agenda se queda abierta durante horas, así que refleja lo que pasa
   * fuera: un paciente que pide cita o pide moverla, o un cambio hecho desde
   * otra pestaña. Tras reconectar se recarga igual, porque en ese hueco los
   * avisos se pierden.
   *
   * Repintar es idempotente (se vuelve a pedir el rango visible), así que un
   * aviso duplicado tras una reconexión no molesta.
   */
  private listenToRemoteChanges() {
    this.notificationStream.notifications$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((notification) => {
        const type = notification.data?.type ?? '';
        if (type.startsWith('APPOINTMENT_')) {
          this.reloadVisibleRange();
        } else if (type === 'CALENDAR_NOTE_REMINDER') {
          this.loadWeekNotes();
        }
      });

    this.notificationStream.reconnected$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.reloadVisibleRange());
  }

  /** Vuelve a pedir lo que hay en pantalla: hoy, el rango del calendario y las notas. */
  private reloadVisibleRange() {
    if (!this.canViewAppointments() || !this.currentUserId()) return;
    this.loadTodayAppointments();
    this.loadWeekAppointments();
    this.loadWeekNotes();
  }

  // ── Navegación ─────────────────────────────────────────────────────────

  navigate(direction: -1 | 1) {
    const api = this.calendarComponent?.getApi();
    if (!api) return;
    if (direction < 0) api.prev();
    else api.next();
  }

  goToToday() {
    this.calendarComponent?.getApi().today();
  }

  setViewByIndex(index: number) {
    const view = VIEW_ORDER[index];
    if (!view) return;
    this.viewIndex.set(index);

    const api = this.calendarComponent?.getApi();
    if (api) {
      api.changeView(view);
    } else {
      this.currentView.set(view);
      persistView(view);
    }
  }

  // ── Buscador de pacientes ──────────────────────────────────────────────

  onPatientSearchChange(value: string) {
    this.patientQuery.set(value);
    if (!value.trim()) {
      this.patientSearchOpen.set(false);
      return;
    }
    this.patientSearchOpen.set(true);
    this.ensureUpcomingLoaded();
  }

  /**
   * Trae una vez todas las citas pendientes de la agenda propia; el filtrado
   * por nombre se hace en local, así que teclear no lanza peticiones.
   */
  private ensureUpcomingLoaded() {
    if (this.upcomingAppointments() !== null || this.searchingPatients()) return;
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.currentUserId();
    if (!tenantId || !userId) return;

    const from = new Date();
    const to = new Date(from);
    to.setMonth(to.getMonth() + UPCOMING_HORIZON_MONTHS);
    const fetchPage = (page: number) =>
      this.appointmentService.getByNutritionist(
        tenantId, userId, from.toISOString(), to.toISOString(), undefined, page, UPCOMING_PAGE_SIZE
      );

    this.searchingPatients.set(true);
    fetchPage(0)
      .pipe(
        expand(res => {
          const next = (res.page?.number ?? 0) + 1;
          return next < (res.page?.totalPages ?? 0) && next < UPCOMING_MAX_PAGES
            ? fetchPage(next)
            : EMPTY;
        }),
        reduce((all, res) => all.concat(res.content ?? []), [] as AppointmentDto[]),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: (appointments) => {
          this.upcomingAppointments.set(
            appointments.filter(a => UPCOMING_STATUSES.includes(a.status))
          );
          this.searchingPatients.set(false);
        },
        error: () => {
          this.searchingPatients.set(false);
          this.notify.error(
            this.transloco.translate('appointments.search_appointments_error'),
            this.transloco.translate('common.error')
          );
        }
      });
  }

  /** La próxima consulta del buscador vuelve a pedir las citas pendientes. */
  private invalidateUpcoming() {
    this.upcomingAppointments.set(null);
  }

  /** Salta al día de la próxima cita del paciente elegido. */
  selectPatient(patient: PatientOption) {
    this.patientQuery.set(patient.label);
    this.patientSearchOpen.set(false);

    const api = this.calendarComponent?.getApi();
    if (!api) return;
    api.gotoDate(new Date(patient.nextStart));
    api.changeView('timeGridDay');
  }

  closePatientSearch() {
    this.patientSearchOpen.set(false);
  }

  onPatientSearchFocus() {
    this.ensureUpcomingLoaded();
    if (this.patientQuery().trim()) this.patientSearchOpen.set(true);
  }

  /** Cierra el desplegable al pulsar fuera del buscador. */
  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent) {
    if (!this.patientSearchOpen()) return;
    const box = this.patientSearchBox?.nativeElement;
    if (box && !box.contains(event.target as Node)) {
      this.patientSearchOpen.set(false);
    }
  }

  /** «jue 12 dic · 10:30», para la fila del buscador. */
  formatNextAppointment(iso: string): string {
    const date = new Date(iso);
    const locale = this.transloco.getActiveLang() === 'en' ? 'en-GB' : 'es-ES';
    const day = date.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
    return `${day} · ${this.formatClock(date)}`;
  }

  /** «09:30», siempre en 24 h como el eje del calendario. */
  private formatClock(date: Date): string {
    return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }

  // ── Datos ──────────────────────────────────────────────────────────────

  private computeDateRanges() {
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    this.todayStart = startOfDay.toISOString();
    this.todayEnd = endOfDay.toISOString();

    const dayOfWeek = now.getDay();
    const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
    const startOfWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() + mondayOffset, 0, 0, 0);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);
    endOfWeek.setHours(23, 59, 59);
    this.weekStart = startOfWeek.toISOString();
    this.weekEnd = endOfWeek.toISOString();
  }

  // ── Alcance de la agenda ───────────────────────────────────────────────

  private resolveInitialScope(): AgendaScope {
    if (typeof sessionStorage === 'undefined') return 'me';
    return sessionStorage.getItem(SCOPE_STORAGE_KEY) || 'me';
  }

  setAgendaScope(scope: AgendaScope | null) {
    const next = scope || 'me';
    if (next === this.agendaScope()) return;
    this.agendaScope.set(next);
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(SCOPE_STORAGE_KEY, next);
    this.loadTodayAppointments();
    this.loadWeekAppointments();
    this.buildCalendarEvents();
  }

  private staffName(id: string): string {
    return this.staff().find(s => s.id === id)?.label ?? '';
  }

  /** Profesionales del centro, solo si se puede elegir entre ellos. */
  private loadStaff() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.canViewCentreAgenda()) {
      // Un alcance guardado de otra sesión con más permisos no vale aquí.
      if (this.agendaScope() !== 'me') this.agendaScope.set('me');
      return;
    }
    this.userRoleService.getUsersByTenantAndType(tenantId, 'STAFF', { size: 100 }).subscribe({
      next: (res) => {
        const options = (res.content ?? [])
          .map(u => ({ id: u.id, label: `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() }))
          .sort((a, b) => a.label.localeCompare(b.label));
        this.staff.set(options);
        const scope = this.agendaScope();
        if (scope !== 'me' && scope !== 'all' && !options.some(o => o.id === scope)) {
          this.setAgendaScope('me');
        } else if (scope !== 'me') {
          // «Todo el centro» necesitaba la lista para saber a quién pedir.
          this.loadTodayAppointments();
          this.loadWeekAppointments();
        }
      },
    });
  }

  /**
   * Citas del alcance elegido en un rango. Sin endpoint de centro, «todo el
   * centro» pide la agenda de cada profesional en paralelo y las une.
   */
  private fetchScopedAppointments(tenantId: string, from: string, to: string): Observable<AppointmentDto[]> {
    const ids = this.scopeIds();
    if (ids.length === 0) return of([]);
    return forkJoin(
      ids.map(id => this.appointmentService.getByNutritionist(tenantId, id, from, to, undefined, 0, 200))
    ).pipe(
      map((pages: Page<AppointmentDto>[]) =>
        pages
          .flatMap(p => p?.content ?? [])
          .sort((a, b) => a.startTime.localeCompare(b.startTime))
      )
    );
  }

  private loadTodayAppointments() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.loadingToday.set(true);
    this.fetchScopedAppointments(tenantId, this.todayStart, this.todayEnd).subscribe({
      next: (appointments) => {
        this.todayAppointments.set(appointments);
        this.loadingToday.set(false);
      },
      error: () => this.loadingToday.set(false)
    });
  }

  private loadWeekAppointments() {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.currentUserId();
    if (!tenantId || !userId || !this.weekStart || !this.weekEnd) return;
    this.loadingWeek.set(true);
    // Cualquier recarga (alta, cambio de estado, aviso remoto) puede cambiar
    // quién tiene cita pendiente: el buscador vuelve a pedirlas al usarse.
    this.invalidateUpcoming();
    this.fetchScopedAppointments(tenantId, this.weekStart, this.weekEnd).subscribe({
      next: (appointments) => {
        this.weekAppointments.set(appointments);
        this.buildCalendarEvents();
        this.loadingWeek.set(false);
      },
      error: () => this.loadingWeek.set(false)
    });
  }

  /**
   * Notas y bloqueos propios del rango visible.
   *
   * El backend filtra por solapamiento, no por contención, así que devuelve
   * entradas que empiezan antes o acaban después del rango: se recortan aquí
   * para no pintar fuera de la vista.
   */
  private loadWeekNotes() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.canViewNotes() || !this.weekStart || !this.weekEnd) return;

    this.calendarNoteService.list(tenantId, this.weekStart, this.weekEnd).subscribe({
      next: (res) => {
        const notes = clipToRange(res?.content ?? [], this.weekStart, this.weekEnd);
        this.weekNotes.set(notes);
        // El formulario de cita valida contra los bloqueos antes de enviar; sin
        // esto solo se enteraría por el `409` del backend.
        this.scheduleAvailability.setTimeBlocks(notes);
        this.buildCalendarEvents();
      },
      // Un fallo al traer las notas no puede dejar la agenda sin citas: se
      // vacían las notas y el calendario sigue siendo utilizable.
      error: () => {
        this.weekNotes.set([]);
        this.buildCalendarEvents();
      }
    });
  }

  private updateTodayScheduleText() {
    const dateStr = this.toLocalDateStr(new Date());
    if (this.scheduleAvailability.isHolidayCached(dateStr)) {
      this.todayScheduleText.set(this.transloco.translate('appointments.legend_holiday'));
      return;
    }
    const formatted = this.scheduleAvailability.getFormattedSchedule(dateStr);
    this.todayScheduleText.set(formatted || this.transloco.translate('appointments.legend_closed'));
  }

  private toLocalDateStr(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  private buildCalendarEvents() {
    const layers = this.layers();
    // El fondo (horario y festivos) no es una capa filtrable: es el lienzo
    // sobre el que se leen las demás, y sin él no se sabe si un hueco libre
    // es que no hay nada o es que el centro está cerrado.
    const appointments = layers.appointments ? this.weekAppointments() : [];
    const events: object[] = [];

    if (this.weekStart && this.weekEnd) {
      const start = new Date(this.weekStart);
      const end = new Date(this.weekEnd);
      for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
        const dateStr = this.toLocalDateStr(d);
        if (this.scheduleAvailability.isHolidayCached(dateStr)) {
          events.push({
            start: dateStr,
            display: 'background',
            backgroundColor: hexToRgba(holidayColor(), 0.15),
          });
        } else {
          const schedule = this.scheduleAvailability.getScheduleForDate(dateStr);
          if (!schedule || schedule.details.length === 0) {
            events.push({
              start: dateStr,
              display: 'background',
              backgroundColor: hexToRgba(closedColor(), 0.15),
            });
          } else {
            schedule.details.forEach(detail => {
              events.push({
                start: `${dateStr}T${detail.startTime}`,
                end: `${dateStr}T${detail.endTime}`,
                display: 'background',
                backgroundColor: hexToRgba(activeHoursColor(), 0.15),
              });
            });
          }
        }
      }
    }

    (appointments || []).forEach(a => {
      const statusClass = STATUS_CLASS[a.status];
      const baseColor = a.typeColor || statusColor(a.status);
      events.push({
        id: a.id,
        title: this.eventTitle(a),
        start: a.startTime,
        end: a.endTime,
        backgroundColor: hexToRgba(baseColor, 0.15),
        borderColor: baseColor,
        classNames: statusClass ? ['fc-event--appointment', statusClass] : ['fc-event--appointment'],
        extendedProps: {
          kind: 'APPOINTMENT',
          status: a.status,
          patientName: a.patientName,
          patientId: a.patientId,
          typeName: a.typeName,
          typeColor: a.typeColor,
          notes: a.notes
        }
      });
    });

    // Las notas son del usuario conectado: mezcladas con la agenda de otro
    // profesional parecerían suyas.
    (this.isOwnAgenda() ? this.weekNotes() : [])
      .filter(note => (note.type === 'TIME_BLOCK' ? layers.blocks : layers.reminders))
      .forEach(note => events.push(this.buildNoteEvent(note)));

    this.calendarEvents.set(events);
    this.fitTimeRange(events);
  }

  /**
   * Recorta la franja horaria visible a lo que la semana usa: una hora antes
   * de lo primero (apertura o cita) y una después de lo último. Con 06–22 fijo
   * la mañana vacía empujaba la jornada fuera de la pantalla en tablet.
   */
  private fitTimeRange(events: object[]) {
    let min = 24;
    let max = 0;
    for (const event of events as { start?: unknown; end?: unknown; allDay?: boolean }[]) {
      if (event.allDay) continue;
      const start = this.timedDate(event.start);
      if (!start) continue;
      const end = this.timedDate(event.end) ?? start;
      min = Math.min(min, start.getHours());
      max = Math.max(max, end.getHours() + (end.getMinutes() > 0 ? 1 : 0));
    }
    const from = min > max ? 8 : Math.max(0, min - 1);
    const to = min > max ? 20 : Math.min(24, Math.max(max + 1, from + 8));
    const pad = (h: number) => `${String(h).padStart(2, '0')}:00:00`;
    const api = this.calendarComponent?.getApi();
    const range = `${from}-${to}`;
    if (!api || range === this.timeRange) return;
    this.timeRange = range;
    api.setOption('slotMinTime', pad(from));
    api.setOption('slotMaxTime', pad(to));
  }

  /** Franja aplicada, para no repintar el calendario si no cambia. */
  private timeRange = '';

  /** Fecha con hora de un evento; `null` si es de día completo o no tiene. */
  private timedDate(value: unknown): Date | null {
    if (value instanceof Date) return value;
    if (typeof value !== 'string' || !value.includes('T')) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  /** En «todo el centro» cada cita lleva su profesional, o no se sabría de quién es. */
  private eventTitle(a: AppointmentDto): string {
    const patient: string = a.patientName || this.transloco.translate<string>('appointments.no_patient');
    return this.agendaScope() === 'all' && a.nutritionistName ? `${patient} · ${a.nutritionistName}` : patient;
  }

  /**
   * Contenido de una cita en las vistas de día y semana.
   *
   * Cuando dos citas se solapan, FullCalendar las pone en columnas y cada una
   * se queda con la mitad (o menos) del ancho: con el nombre completo en una
   * línea solo se leía «María…» en ambas. Por eso se pintan tres variantes del
   * nombre —completo, «María G.» e iniciales— y el CSS (container queries en
   * `styles-fullcalendar.css`) muestra la que cabe. El nombre ocupa la primera
   * línea y puede partirse; la hora pasa debajo, que es lo menos distintivo.
   *
   * Se construye con nodos DOM (no `html`) porque el nombre lo escribe el
   * usuario. En la vista de mes se deja el contenido por defecto.
   */
  private renderAppointmentContent(arg: EventContentArg) {
    if (arg.event.extendedProps['kind'] !== 'APPOINTMENT' || !arg.view.type.startsWith('timeGrid')) {
      return true;
    }

    const name = arg.event.title;
    const root = document.createElement('div');
    root.className = 'fc-appt';

    const nameEl = document.createElement('div');
    nameEl.className = 'fc-appt__name';
    for (const [variant, text] of [
      ['full', name],
      ['short', this.shortName(name)],
      ['initials', this.getInitials(name)],
    ] as const) {
      const span = document.createElement('span');
      span.className = `fc-appt__${variant}`;
      span.textContent = text;
      // Solo la variante completa se anuncia: las otras son abreviaturas visuales.
      if (variant !== 'full') span.setAttribute('aria-hidden', 'true');
      nameEl.appendChild(span);
    }
    root.appendChild(nameEl);

    if (arg.timeText) {
      // Rango completo y, para columnas estrechas, solo la hora de inicio: el
      // CSS muestra la que cabe en lugar de cortar «10:00 - 1…».
      const time = document.createElement('div');
      time.className = 'fc-appt__time';
      const range = document.createElement('span');
      range.className = 'fc-appt__time-range';
      range.textContent = arg.timeText;
      time.appendChild(range);
      if (arg.event.start) {
        const start = document.createElement('span');
        start.className = 'fc-appt__time-start';
        start.setAttribute('aria-hidden', 'true');
        start.textContent = this.formatClock(arg.event.start);
        time.appendChild(start);
      }
      root.appendChild(time);
    }

    return { domNodes: [root] };
  }

  /**
   * Atributos de la cita ya montada en el DOM:
   * - `title`: tooltip nativo con nombre completo, hora y tipo, que es lo que
   *   se pierde cuando la columna es estrecha.
   * - `--appt-tint`: el color de la cita, para que al pasar el ratón (y la
   *   cita se ensanche por encima de sus vecinas) el fondo sea opaco.
   * - `data-mascot-appointment`: la mascota abre una cita concreta pulsándola,
   *   como la persona, y la encuentra por su id (`open_appointment_status`).
   */
  private decorateAppointmentEvent(arg: EventMountArg) {
    const props = arg.event.extendedProps;
    if (props['kind'] !== 'APPOINTMENT') return;

    if (arg.event.id) arg.el.setAttribute('data-mascot-appointment', arg.event.id);

    const start = arg.event.start;
    const end = arg.event.end;
    const time = start ? `${this.formatClock(start)}${end ? `–${this.formatClock(end)}` : ''}` : '';
    const parts = [arg.event.title, time, props['typeName'] as string | undefined, this.getStatusLabel(props['status'] as string)];
    arg.el.setAttribute('title', parts.filter(Boolean).join(' · '));

    if (arg.event.backgroundColor) {
      arg.el.style.setProperty('--appt-tint', arg.event.backgroundColor);
    }
  }

  /** «María García López» → «María G.»; un solo nombre se deja igual. */
  private shortName(name: string): string {
    const words = name.trim().split(/\s+/);
    if (words.length < 2) return name;
    return `${words[0]} ${words[1][0]}.`;
  }

  /**
   * Las notas se pintan en un plano distinto al de las citas.
   *
   * Un `TIME_BLOCK` es una franja no disponible: va como evento de fondo con
   * trama diagonal (la trama, y no solo el color, es lo que lo distingue de
   * "centro cerrado", según el mínimo de accesibilidad de la guía). Un
   * `REMINDER` es informativo y va como evento normal en su color; si es
   * puntual —inicio igual que fin— se marca como chincheta en lugar de pintar
   * una franja de altura cero.
   */
  private buildNoteEvent(note: CalendarNoteDto) {
    const color = noteColor(note);
    const isBlock = note.type === 'TIME_BLOCK';
    const classNames = ['fc-event--note'];
    if (isBlock) classNames.push('fc-event--time-block');
    if (!isBlock && isPointInTime(note)) classNames.push('fc-event--note-point');

    return {
      id: `note:${note.id}`,
      title: note.title,
      start: note.startTime,
      // Una entrada puntual sin `end` evita que FullCalendar la colapse.
      end: isPointInTime(note) ? undefined : note.endTime,
      allDay: note.allDay,
      // No se usa `display: 'background'`: FullCalendar no emite `eventClick`
      // sobre los eventos de fondo y entonces un bloqueo no podría abrirse para
      // editarlo ni borrarlo. La distinción visual la da la trama en CSS.
      backgroundColor: isBlock ? hexToRgba(color, 0.18) : color + '20',
      borderColor: color,
      classNames,
      extendedProps: { kind: 'NOTE', noteId: note.id }
    };
  }

  private onDatesSet(info: DatesSetArg) {
    this.rangeLabel.set(info.view.title);

    const view = info.view.type as AgendaViewType;
    if (VIEW_ORDER.includes(view)) {
      this.currentView.set(view);
      this.viewIndex.set(VIEW_ORDER.indexOf(view));
      persistView(view);
    }

    this.weekStart = info.start.toISOString();
    this.weekEnd = info.end.toISOString();
    this.loadWeekAppointments();
    this.loadWeekNotes();
  }

  handleEventClick(info: EventClickArg | { event: { extendedProps: Record<string, unknown>; id?: string; start?: Date } }) {
    const props = info.event.extendedProps;

    if (props['kind'] === 'NOTE') {
      this.openNoteDetail(props['noteId'] as string);
      return;
    }

    const appointment = info.event.id ? this.findAppointment(info.event.id as string) : undefined;

    if ((props['status'] === 'SCHEDULED' || props['status'] === 'PROPOSED') && appointment) {
      this.modal.open<boolean, { appointment: AppointmentDto }>(
        AppointmentActionDialog,
        {
          label: `${appointment.patientName ?? this.transloco.translate('appointments.no_patient')} — ${this.getStatusLabel(appointment.status)}`,
          size: 'l',
          data: { appointment }
        }
      ).subscribe((result) => {
        if (result) {
          this.loadTodayAppointments();
          this.loadWeekAppointments();
        }
      });
    } else {
      const patientName = (props['patientName'] as string) || this.transloco.translate('appointments.no_patient');
      this.notify.info(
        `${patientName}: ${(props['typeName'] as string) || this.transloco.translate('appointments.title')} — ${this.getStatusLabel(props['status'] as string)}`
      );
    }
  }

  private openNoteDetail(noteId: string) {
    const note = this.weekNotes().find(n => n.id === noteId);
    if (!note) return;

    this.modal.open<boolean, CalendarNoteDetailData>(CalendarNoteDetailDialog, {
      label: this.transloco.translate('calendar_notes.detail_title'),
      size: 'm',
      data: { note }
    }).subscribe((changed) => {
      if (changed) this.loadWeekNotes();
    });
  }

  private findAppointment(id: string): AppointmentDto | undefined {
    return this.weekAppointments().find(a => a.id === id)
      || this.todayAppointments().find(a => a.id === id);
  }

  /**
   * Pulsar un hueco abre el mismo diálogo de creación que el botón.
   *
   * Ya no se corta en festivos, días cerrados ni fechas pasadas: un bloqueo
   * existe justamente para marcar ausencias fuera de lo previsto y las notas
   * admiten el pasado. La validación de horario sigue viva donde importa —
   * dentro del formulario de cita, que avisa si el centro está cerrado.
   */
  handleDateClick(info: DateClickArg) {
    const dateStr = this.toLocalDateStr(info.date);
    const schedule = this.scheduleAvailability.getScheduleForDate(dateStr);

    this.showCreateDialog(this.withOpeningTime(info.date, schedule?.details ?? []));
  }

  /**
   * En la vista de mes el clic llega a las 00:00; se propone la hora de
   * apertura del centro en lugar de medianoche.
   */
  private withOpeningTime(date: Date, details: { startTime: string }[]): Date {
    const result = new Date(date);
    if (date.getHours() !== 0 || date.getMinutes() !== 0) return result;

    const [hours, minutes] = (details[0]?.startTime ?? '09:00').split(':').map(Number);
    result.setHours(hours || 0, minutes || 0, 0, 0);
    return result;
  }

  markAttended(appointment: AppointmentDto) {
    this.updateStatus(appointment, 'COMPLETED');
  }

  markNoShow(appointment: AppointmentDto) {
    this.updateStatus(appointment, 'NO_SHOW');
  }

  cancelAppointment(appointment: AppointmentDto) {
    this.updateStatus(appointment, 'CANCELLED');
  }

  /** Si la cita tiene un cambio de estado en curso. */
  isUpdating(appointmentId: string): boolean {
    return this.statusChange.isUpdating(appointmentId);
  }

  private updateStatus(appointment: AppointmentDto, status: AppointmentStatusChange) {
    this.statusChange.changeStatus(appointment, status).subscribe((changed) => {
      if (!changed) return;
      this.loadTodayAppointments();
      this.loadWeekAppointments();
    });
  }

  /**
   * Punto de entrada **único** para crear en la agenda.
   *
   * Si el usuario no puede gestionar notas, el selector no aporta nada y se va
   * directo al formulario de cita: un diálogo con una sola opción sería ruido.
   */
  showCreateDialog(prefilledDate?: Date) {
    if (!this.canManageNotes()) {
      this.showNewAppointmentDialog(prefilledDate);
      return;
    }

    this.modal.open<CreateEntryResult, CreateEntryDialogData>(CreateEntryDialog, {
      label: this.transloco.translate('calendar_notes.create_entry_title'),
      // Tres opciones en fila: la talla `s` (480 px) se queda corta para los
      // tres botones; `m` es la de formularios cortos (Guía §6).
      size: 'm',
      data: { startTime: prefilledDate }
    }).subscribe((result) => {
      if (result === 'APPOINTMENT') {
        this.showNewAppointmentDialog(prefilledDate);
      } else if (result === 'NOTE') {
        this.loadWeekNotes();
      }
    });
  }

  /** Lista de espera del centro (P10). Al cerrarla se recarga por si se aceptó algún hueco. */
  openWaitlist() {
    this.modal.open<void>(WaitlistDialog, {
      label: this.transloco.translate('waitlist.title'),
      size: 'l',
    }).subscribe({
      complete: () => {
        this.loadTodayAppointments();
        this.loadWeekAppointments();
      },
    });
  }

  showNewAppointmentDialog(prefilledDate?: Date) {
    this.modal.open<boolean, { nutritionistId?: string; startTime?: Date }>(
      AppointmentFormDialog,
      {
        label: this.transloco.translate('appointments.schedule_new'),
        size: null,
        data: { nutritionistId: this.prefillNutritionistId(), startTime: prefilledDate }
      }
    ).subscribe((result) => {
      if (result) {
        this.loadTodayAppointments();
        this.loadWeekAppointments();
      }
    });
  }

  /** Mirando la agenda de un profesional, la cita nueva es para él. */
  private prefillNutritionistId(): string {
    const scope = this.agendaScope();
    return scope === 'me' || scope === 'all' ? this.currentUserId() : scope;
  }

  getStatusLabel(status: string): string {
    const key = `appointments.status_${status.toLowerCase()}`;
    return this.transloco.translate(key);
  }

  getInitials(name: string): string {
    return name
      .split(' ')
      .map(w => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  }

  formatTime(isoString: string): string {
    if (!isoString) return '';
    const date = new Date(isoString);
    return date.toLocaleTimeString(currentDateLocale(), { hour: '2-digit', minute: '2-digit' });
  }
}
