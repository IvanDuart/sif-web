import { Component, inject, signal, computed, OnInit, ViewChild, ElementRef, OnDestroy, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subject, Subscription, debounceTime, forkJoin } from 'rxjs';
import { take } from 'rxjs/operators';
import { ModalService, NotificationService, ConfirmService } from '../../core/ui';
import { AuthService } from '../../core/auth/auth.service';
import { ThemeService } from '../../core/branding/theme.service';
import { FullCalendarModule } from '@fullcalendar/angular';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import esLocale from '@fullcalendar/core/locales/es';
import type { CalendarOptions, EventClickArg, DatesSetArg } from '@fullcalendar/core';
import { UserTenantRoleService } from '../../core/api/services/user-tenant-role.api';
import { PatientEventService } from '../../core/api/services/patient-event.api';
import { BodyMeasurementService } from '../../core/api/services/body-measurement.api';
import { MenuService } from '../../core/api/services/menu.api';
import { AppointmentService } from '../../core/api/services/appointment.api';
import { ChatThreadService } from '../../core/api/services/chat-thread.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { TenantBrandingService } from '../../core/api/services/tenant-branding.api';
import { MenuTemplateService } from '../../core/api/services/menu-template.api';
import { AppUserDto, ClinicalStatus, CLINICAL_STATUS_READ_ONLY, UserTenantProfileDto } from '../../core/api/models/user.model';
import { PatientEventDto } from '../../core/api/models/patient-event.model';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { BodyMeasurementDto, MeasurementHistoryDto, MeasurementPoint, BodySegment, MeasurementSource, measurementOrigin, isPendingReview, actorName } from '../../core/api/models/body-measurement.model';
import { Menu } from '../../core/api/models/menu.model';
import { AppointmentDto } from '../../core/api/models/appointment.model';
import { Page } from '../../core/api/models/page.model';
import { IfPermissionDirective } from '../../core/permissions/if-permission.directive';
import { EmptyState } from '../../shared/ui/empty-state';
import { PaginationFooter } from '../../shared/ui/pagination-footer';
import { MeasurementFormDialog } from './measurement-form.dialog';
import { BoneMassDialog, BoneMassDialogInput } from './bone-mass.dialog';
import { EditUserDialog } from './edit-user.dialog';
import { AppointmentFormDialog } from '../appointments/appointment-form.dialog';
import { WaterIntakeWidget } from '../tenant/dashboard/components/water-intake-widget';
import { PatientEventFormDialog } from './patient-event-form.dialog';
import { AssignMenuTemplateDialog } from './assign-menu-template.dialog';
import { AssignNutritionistDialog, AssignNutritionistDialogInput } from './assign-nutritionist.dialog';
import { ClinicalStatusDialog, ClinicalStatusDialogInput } from './clinical-status.dialog';
import { PatientDiaryTab } from './patient-diary-tab';
import { PatientConsentTab } from './patient-consent-tab';
import { PatientFormsTab } from './patient-forms-tab';
import {
  groupPatientTabs,
  rememberTab,
  rememberedTab,
  sectionOf,
  type PatientFileGroupId,
  type PatientFileSection,
  type PatientFileTab,
} from './patient-file-sections';
import { ClinicalStatusChangeDto } from '../../core/api/models/user.model';
import { MenuUploadDialog } from '../menus/menu-upload.dialog';
import { MenuFormDialog } from '../menus/menu-form.dialog';
import { formatInstant, formatInstantShort, formatInstantWithTime } from '../../shared/utils/date';
import { bodyCompositionReportView, type ReportTone, type SegmentalMode, type SegmentView } from '../../shared/body-composition/body-composition-report';
import { METRIC_SERIES, buildChartConfig, cssColor, hexToRgba, pendingReviewColor, themePrimary } from '../../shared/utils/chart-config';
import { isSeriesVisible, saveVisibleSeries } from '../../shared/utils/chart-series-prefs';
import type { ChartConfiguration } from 'chart.js/auto';

import { Chart, registerables } from 'chart.js';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { SkeletonComponent } from 'boneyard-js/angular';
import { TuiButton, TuiCheckbox, TuiDataList, TuiDropdown, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiBadge, TuiProgress, TuiSegmented, TuiTabs, TuiTextarea } from '@taiga-ui/kit';
import { TuiTable } from '@taiga-ui/addon-table';
import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import type { MascotAction } from '../assistant/mascot/fill/descriptor';
import { PATIENT_PROFILE_SURFACE } from '../assistant/mascot/fill/surfaces/patient-profile.surface';
import { CLINICAL_STATUS_OPENER } from '../assistant/mascot/fill/surfaces/clinical-status.surface';
import { PATIENT_EVENT_OPENER } from '../assistant/mascot/fill/surfaces/patient-event.surface';
import { ASSIGN_NUTRITIONIST_OPENER } from '../assistant/mascot/fill/surfaces/assign-nutritionist.surface';
import { MENU_TEMPLATE_OPENER } from '../assistant/mascot/fill/surfaces/menu-template.surface';
import { MEASUREMENT_OPENER } from '../assistant/mascot/fill/surfaces/measurement.surface';
import { APPOINTMENT_OPENER } from '../assistant/mascot/fill/surfaces/appointment.surface';

Chart.register(...registerables);

/** Pieza del esquema corporal SVG. */
export interface SegmentalFigureItem {
  id: BodySegment;
  x: number;
  y: number;
  width: number;
  height: number;
  rx: number;
  labelX: number;
  labelY: number;
  /** Alineación del rótulo: a la izquierda/derecha de la extremidad, centrado en el tronco. */
  labelAnchor: 'start' | 'middle' | 'end';
  valueText: string;
  onTrunk: boolean;
  color: string;
  title: string;
  /** `true` si la masa del segmento procede del reparto anatómico. */
  estimatedMass: boolean;
}

/** Marca de la banda de referencia de cada celda. */
const TONE_CLASS: Record<ReportTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  err: 'bg-err',
  info: 'bg-info',
  none: 'bg-surface-400'
};

/** Zona del esquema corporal: roja con alerta del par, verde evaluada sin alerta, neutra sin par. */
const SEGMENT_COLOR: Record<SegmentView['tone'], string> = {
  err: 'var(--err)',
  ok: 'var(--ok)',
  none: 'var(--ink-3)'
};

/** Geometría del esquema corporal (viewBox 0 0 140 230). El lado derecho del
 *  paciente se dibuja a la izquierda de la imagen, como en el diseño. */
const SEGMENT_GEOMETRY: Record<BodySegment, { x: number; y: number; width: number; height: number; rx: number }> = {
  TRUNK: { x: 52, y: 38, width: 36, height: 66, rx: 9 },
  RIGHT_ARM: { x: 34, y: 42, width: 14, height: 58, rx: 7 },
  LEFT_ARM: { x: 92, y: 42, width: 14, height: 58, rx: 7 },
  RIGHT_LEG: { x: 53, y: 108, width: 16, height: 84, rx: 8 },
  LEFT_LEG: { x: 71, y: 108, width: 16, height: 84, rx: 8 }
};

/** Rótulo de cada segmento. Los de brazos y piernas se colocan **fuera** de la
 *  extremidad (a su izquierda/derecha) para que no se solapen entre sí ni con los
 *  rótulos de lado, evitando el amontonamiento en piernas. */
const SEGMENT_LABEL: Record<BodySegment, { x: number; y: number; anchor: 'start' | 'middle' | 'end' }> = {
  TRUNK: { x: 70, y: 74, anchor: 'middle' },
  RIGHT_ARM: { x: 31, y: 73, anchor: 'end' },
  LEFT_ARM: { x: 109, y: 73, anchor: 'start' },
  RIGHT_LEG: { x: 50, y: 152, anchor: 'end' },
  LEFT_LEG: { x: 90, y: 152, anchor: 'start' }
};

/** Cifra del resumen del perfil (tira de figuras de la Guía). */
export interface ProfileFigure {
  id: string;
  labelKey: string;
  valueText: string;
  unit: string;
  deltaText: string | null;
  toneClass: string;
}

@Component({
  selector: 'app-user-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    IfPermissionDirective,
    TranslocoDirective,
    EmptyState,
    FullCalendarModule,
    WaterIntakeWidget,
    SkeletonComponent,
    TuiButton,
    TuiBadge,
    TuiProgress,
    TuiTable,
    TuiTabs,
    TuiTextfield,
    TuiTextarea,
    TuiLabel,
    TuiCheckbox,
    TuiSegmented,
    TuiDropdown,
    TuiDataList,
    PaginationFooter,
    PatientDiaryTab,
    PatientConsentTab,
    PatientFormsTab
  ],
  templateUrl: './user-detail.page.html'
})
export default class UserDetailPage implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly userTenantRoleService = inject(UserTenantRoleService);
  private readonly measurementService = inject(BodyMeasurementService);
  private readonly menuService = inject(MenuService);
  private readonly templateService = inject(MenuTemplateService);
  private readonly tenantBrandingService = inject(TenantBrandingService);
  private readonly appointmentService = inject(AppointmentService);
  private readonly chatThreads = inject(ChatThreadService);
  private readonly patientEventService = inject(PatientEventService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly modal = inject(ModalService);
  private readonly transloco = inject(TranslocoService);
  private readonly permissionsService = inject(PermissionsService);
  private readonly themeService = inject(ThemeService);

  constructor() {
    // Ni el diálogo de medidas ni el de cita están en pantalla hasta que
    // alguien los abre: se apunta cómo se abren para que los abra la mascota
    // si hace falta. Los botones ya están detrás de su permiso
    // (`MANAGE_USER`, `MANAGE_APPOINTMENTS`), así que esto no da acceso a nada
    // nuevo: si el botón no está, la mascota no encuentra qué pulsar.
    const fillService = inject(MascotFillService);
    fillService.registerOpener(MEASUREMENT_OPENER);
    fillService.registerOpener(APPOINTMENT_OPENER);
    fillService.registerOpener(CLINICAL_STATUS_OPENER);
    fillService.registerOpener(ASSIGN_NUTRITIONIST_OPENER);
    fillService.registerOpener(PATIENT_EVENT_OPENER);
    fillService.registerOpener(MENU_TEMPLATE_OPENER);

    // Qué ficha tiene abierta la persona y en qué estado está: el id y el tipo
    // para saber de quién se habla; la pestaña y la evolución reciente para
    // responder preguntas («¿ha bajado de peso?») sin volver a pedir datos.
    fillService.provideExtras('patient', () => {
      const open = this.user();
      if (!open) return null;
      const pts = this.lastTwoPoints();
      const round1 = (v: number) => Math.round(v * 10) / 10;
      const evolutionDelta =
        pts.length >= 2
          ? {
              latestDate: pts[0].measuredAt,
              previousDate: pts[1].measuredAt,
              weightDeltaKg:
                pts[0].weightKg != null && pts[1].weightKg != null
                  ? round1(pts[0].weightKg - pts[1].weightKg)
                  : null,
              bodyFatDeltaPct:
                pts[0].bodyFatPct != null && pts[1].bodyFatPct != null
                  ? round1(pts[0].bodyFatPct - pts[1].bodyFatPct)
                  : null,
            }
          : null;
      return {
        id: open.id,
        userType: open.userType,
        activeTab: this.activeTabId(),
        clinicalStatus: open.clinicalStatus ?? null,
        activeMenuId: this.activeMenu()?.id ?? null,
        measurementsCount: this.totalRecords(),
        evolutionDelta,
      };
    });

    // Lo que esta ficha sabe hacer sin rellenar un formulario: abrir el chat 1:1
    // y descargar el informe de composición corporal de la medición abierta.
    const actions: MascotAction[] = [
      {
        id: 'open_patient_chat',
        description: 'Abre el chat directo 1:1 con el paciente de la ficha actual.',
        selector: '[data-mascot-point="open-patient-chat"]',
        run: () => {
          this.openChat();
          return { ok: true };
        },
      },
      {
        id: 'download_composition_pdf',
        description: 'Descarga el informe PDF de composición corporal de la medición seleccionada.',
        selector: '[data-mascot-point="download-composition-pdf"]',
        run: () => {
          if (!this.canDownloadCompositionPdf()) return { ok: false, error: 'Sin permiso para descargar el informe.' };
          this.downloadCompositionPdf();
          return { ok: true };
        },
      },
    ];
    for (const action of actions) fillService.registerAction(action);

    // La anamnesis la puede rellenar la mascota. Esta pantalla no tiene botón
    // de guardar —se guarda sola—, así que una escritura definitiva dispara su
    // propio guardado; las intermedias del tecleo no.
    fillService.register(
      {
        ...PATIENT_PROFILE_SURFACE,
        // La anamnesis es dato clínico: solo viaja al modelo cuando la persona
        // está mirando esa pestaña (o las pautas, que comparten la superficie).
        contextual: () => ['patient_profile', 'fixed_guidelines'].includes(this.activeTabId()),
      },
      {
      get: (key) =>
        key === 'observations'
          ? this.editObservations()
          : (this.editProfileData() as Record<string, unknown>)[key],
      set: (key, value, options) => {
        // Las observaciones no son de la anamnesis sino de las pautas fijas,
        // que tienen su propio editor y su propio botón: la mascota las
        // escribe y las guarda la persona con "Guardar pautas".
        if (key === 'observations') {
          this.editObservations.set(value === null || value === undefined ? '' : String(value));
          return;
        }
        // El objetivo de agua viaja como entero al backend.
        if (key === 'waterGoalMl') {
          const numeric = value === null || value === undefined || value === '' ? NaN : Number(value);
          this.editProfileData.update((data) => ({
            ...data,
            waterGoalMl: Number.isFinite(numeric) ? Math.round(Math.min(10000, Math.max(1, numeric))) : null,
          }));
          if (!options?.silent) this.persistProfile();
          return;
        }
        this.editProfileData.update((data) => ({ ...data, [key]: value ?? null }));
        if (!options?.silent) this.persistProfile();
      },
      },
    );

    // Subscribe to theme changes and rebuild chart when theme toggles
    effect(() => {
      this.themeService.colorScheme(); // Reactive dependency
      if (this.measurementHistory() && this.chartLoaded()) {
        // Rebuild chart on next tick to allow CSS variables to update
        requestAnimationFrame(() => {
          const history = this.measurementHistory();
          if (history) {
            this.buildChart(history);
          }
        });
      }
    });
  }

  aiEnabled = signal(false);

  // Metadata describing the structured medical checklist and lifestyle/nutrition fields rendered in the profile tab.
  readonly checklistFields = [
    { id: 'hasDiabetes', notesId: 'diabetesNotes', icon: 'fa-solid fa-droplet' },
    { id: 'hasHypertension', notesId: 'hypertensionNotes', icon: 'fa-solid fa-heart-pulse' },
    { id: 'hasHeartDisease', notesId: 'heartDiseaseNotes', icon: 'fa-solid fa-heart' },
    { id: 'hasCholesterol', notesId: 'cholesterolNotes', icon: 'fa-solid fa-droplet' },
    { id: 'hasAllergiesAsthma', notesId: 'allergiesAsthmaNotes', icon: 'fa-solid fa-allergies' },
    { id: 'hasLiverDisease', notesId: 'liverDiseaseNotes', icon: 'fa-solid fa-filter' },
    { id: 'hasGallbladderDisease', notesId: 'gallbladderDiseaseNotes', icon: 'fa-solid fa-vial' },
    { id: 'hasKidneyDisease', notesId: 'kidneyDiseaseNotes', icon: 'fa-solid fa-water' },
    { id: 'hasStomachDisease', notesId: 'stomachDiseaseNotes', icon: 'fa-solid fa-bowl-food' },
    { id: 'hasUricAcidGout', notesId: 'uricAcidGoutNotes', icon: 'fa-solid fa-shoe-prints' },
    { id: 'hasCirculationIssues', notesId: 'circulationIssuesNotes', icon: 'fa-solid fa-wave-square' },
    { id: 'hasThyroidIssues', notesId: 'thyroidIssuesNotes', icon: 'fa-solid fa-ankh' },
    { id: 'hasAnemia', notesId: 'anemiaNotes', icon: 'fa-solid fa-disease' },
    { id: 'hasConstipation', notesId: 'constipationNotes', icon: 'fa-solid fa-toilet' },
    { id: 'hasMusculoskeletalIssues', notesId: 'musculoskeletalIssuesNotes', icon: 'fa-solid fa-bone' },
    { id: 'hasSurgeries', notesId: 'surgeriesNotes', icon: 'fa-solid fa-scissors' },
    { id: 'hasMenstrualCycleIssues', notesId: 'menstrualCycleIssuesNotes', icon: 'fa-solid fa-venus' },
    { id: 'hasSleepIssues', notesId: 'sleepIssuesNotes', icon: 'fa-solid fa-moon' }
  ];

  readonly lifestyleTextFields = [
    { id: 'habits', icon: 'fa-solid fa-mug-hot' },
    { id: 'lifestyle', icon: 'fa-solid fa-bed' },
    { id: 'exercise', icon: 'fa-solid fa-dumbbell' },
    { id: 'psyche', icon: 'fa-solid fa-face-smile' },
    { id: 'foodPreferences', icon: 'fa-solid fa-utensils' }
  ];

  user = signal<AppUserDto | null>(null);
  measurements = signal<BodyMeasurementDto[]>([]);
  measurementHistory = signal<MeasurementHistoryDto | null>(null);
  /** Filtro `pendingReview=true`: solo las tomas del paciente sin revisar. */
  readonly pendingOnly = signal(false);
  readonly reviewingMeasurementId = signal<string | null>(null);
  /** Nº de tomas del paciente pendientes de revisión (sobre el histórico completo). */
  readonly pendingReviewCount = computed(
    () => (this.measurementHistory()?.points ?? []).filter(isPendingReview).length
  );
  menus = signal<Menu[]>([]);
  activeMenu = signal<Menu | null>(null);
  appointments = signal<AppointmentDto[]>([]);
  loadingUser = signal(true);
  loadingMeasurements = signal(true);
  loadingMenus = signal(true);
  loadingAppointments = signal(true);
  totalRecords = signal(0);
  userId = '';

  // Patients only: team members have their own file at `/staff/:id`.
  readonly backRoute = '/patients';

  canViewPatientProfile = computed(() => this.permissionsService.has('VIEW_PATIENT_PROFILE'));
  canManagePatientProfile = computed(() => this.permissionsService.has('MANAGE_PATIENT_PROFILE'));
  canViewAppointments = computed(() => this.permissionsService.has('VIEW_APPOINTMENTS'));
  canManageMenu = computed(() => this.permissionsService.has('MANAGE_MENU'));
  canViewPatientEvents = computed(() => this.permissionsService.has('VIEW_PATIENT_EVENTS'));
  canManagePatientEvents = computed(() => this.permissionsService.has('MANAGE_PATIENT_EVENTS'));
  /** El diario lo consulta el personal con `VIEW_PATIENT_DIARY`. */
  canViewPatientDiary = computed(
    () => this.permissionsService.has('VIEW_PATIENT_DIARY') || this.canViewPatientProfile()
  );
  canManageUsers = computed(() => this.permissionsService.has('MANAGE_USER'));
  /** Consentimiento RGPD del paciente (Fase 1C · C1). */
  canViewConsent = computed(() => this.permissionsService.has('VIEW_CONSENT'));
  /** Formularios del paciente (Fase 1C · C2). */
  canViewForms = computed(() => this.permissionsService.has('VIEW_FORMS'));

  /** `true` si el estado clínico bloquea cualquier escritura bajo el tenant (P1). */
  readonly isClinicalReadOnly = computed(() => {
    const status = this.user()?.clinicalStatus;
    return status ? CLINICAL_STATUS_READ_ONLY.includes(status) : false;
  });

  clinicalStatusLabel(status: ClinicalStatus): string {
    return `clinical_status.${status.toLowerCase()}`;
  }

  clinicalStatusAppearance(status: ClinicalStatus): 'positive' | 'warning' | 'neutral' | 'negative' {
    switch (status) {
      case 'ACTIVE': return 'positive';
      case 'ONBOARDING': return 'warning';
      case 'PAUSED': return 'warning';
      case 'DISCHARGED': return 'neutral';
      case 'DROPPED_OUT': return 'negative';
      default: return 'neutral';
    }
  }

  /**
   * Titular nutritionist of the patient (V45). Resolved separately because
   * `GET /users/{userId}` returns AppUser_Full, which does not carry the
   * assigned-nutritionist fields (those live on TenantUserDto).
   */
  assignedNutritionist = signal<{ id: string | null; name: string | null }>({ id: null, name: null });

  /** El paciente activa sus propios menús, salvo en pausa, de alta o en abandono. */
  canActivateMenus = computed(() =>
    this.canManageMenu() ||
    (this.tenantCtx.canWriteOwnData() && this.authService.user()?.id === this.userId)
  );

  canDownloadCompositionPdf = computed(() =>
    this.permissionsService.has('VIEW_USER') ||
    (this.user()?.userType === 'PATIENT' && this.authService.user()?.id === this.userId)
  );

  /**
   * Los dos últimos puntos de la evolución (más reciente primero). `points`
   * viene del backend ordenado de más nuevo a más viejo, pero se reordena por
   * si acaso; si aún no hay histórico se usa la primera página de mediciones.
   */
  private readonly lastTwoPoints = computed<MeasurementPoint[]>(() => {
    const history = this.measurementHistory()?.points ?? [];
    const source: MeasurementPoint[] = [...(history.length ? history : this.measurements())];
    source.sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime());
    return source.slice(0, 2);
  });

  /** Tira de cifras del Perfil: valor actual + variación desde la visita anterior. */
  readonly profileFigures = computed<ProfileFigure[]>(() => {
    const [last, prev] = this.lastTwoPoints();
    if (!last) return [];

    const defs: {
      id: string;
      labelKey: string;
      value: number | null | undefined;
      previous: number | null | undefined;
      unit: string;
      /** En el resumen, subir es positivo (agua y masa muscular). */
      higherIsBetter?: boolean;
    }[] = [
      { id: 'weight', labelKey: 'users.fig_weight', value: last.weightKg, previous: prev?.weightKg, unit: 'kg' },
      { id: 'bmi', labelKey: 'users.fig_bmi', value: last.bmi, previous: prev?.bmi, unit: '' },
      { id: 'fat', labelKey: 'users.fig_fat', value: last.bodyFatPct, previous: prev?.bodyFatPct, unit: '' },
      { id: 'water', labelKey: 'users.fig_water', value: last.bodyWaterPct, previous: prev?.bodyWaterPct, unit: '', higherIsBetter: true },
      { id: 'muscle', labelKey: 'users.fig_muscle', value: last.muscleMassPct, previous: prev?.muscleMassPct, unit: '', higherIsBetter: true },
    ];

    return defs
      .filter(d => d.value !== null && d.value !== undefined)
      .map(d => {
        const value = d.value as number;
        const delta = d.previous !== null && d.previous !== undefined ? value - (d.previous as number) : null;
        const sign = delta === null || delta === 0 ? '' : delta > 0 ? '+' : '−';
        const isFlat = delta === null || Math.abs(delta) < 0.05;
        const improving = delta !== null && (d.higherIsBetter ? delta > 0 : delta < 0);
        return {
          id: d.id,
          labelKey: d.labelKey,
          valueText: value.toFixed(1),
          unit: d.unit,
          deltaText: isFlat
            ? null
            : `${sign}${Math.abs(delta as number).toFixed(1)}${d.unit ? ' ' + d.unit : ''}`,
          toneClass: isFlat ? 'text-surface-400' : improving ? 'text-ok' : 'text-err-text',
        };
      });
  });

  readonly measurementsCount = computed(() => {
    const history = this.measurementHistory()?.points?.length;
    return history && history > 0 ? history : this.totalRecords();
  });

  readonly latestMeasurementDate = computed<string | null>(() => {
    const point = this.lastTwoPoints()[0];
    return point?.measuredAt ?? this.user()?.lastMeasurement?.measuredAt ?? null;
  });

  readonly wristCircumference = computed<number | null>(() =>
    this.user()?.lastMeasurement?.wristCircumferenceCm
      ?? this.activeCompositionReport()?.patient?.wristCircumferenceCm
      ?? null
  );

  readonly symmetryAlert = computed(() => this.activeCompositionReport()?.symmetry?.hasAnyAsymmetryAlert === true);

  readonly nextAppointment = computed<AppointmentDto | null>(() => {
    const now = Date.now();
    return this.appointments()
      .filter(a => (a.status === 'SCHEDULED' || a.status === 'PROPOSED') && new Date(a.startTime).getTime() >= now)
      .sort((a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime())[0] ?? null;
  });

  patientProfile = signal<UserTenantProfileDto | null>(null);
  loadingProfile = signal(false);
  calculatingComposition = signal(false);
  downloadingCompositionPdf = signal(false);
  /** Id de la medición cuyo PDF se está descargando desde el histórico. */
  downloadingMeasurementPdfId = signal<string | null>(null);
  /** Menú «Más acciones» de la cabecera (restablecer contraseña). */
  moreActionsOpen = false;
  isSendingResetPassword = signal(false);

  /** Vista activa del análisis segmental: masa magra (por defecto) o masa grasa. */
  readonly segmentalMode = signal<SegmentalMode>('lean');

  setSegmentalMode(mode: SegmentalMode) {
    this.segmentalMode.set(mode);
  }

  /** Informe de composición corporal vigente, el mismo que ve el paciente en «Mi informe». */
  readonly compositionView = computed(() =>
    bodyCompositionReportView({
      measurements: [this.user()?.lastMeasurement, ...this.measurements()],
      snapshot: this.patientProfile()?.bodyCompositionReport,
      segmentalMode: this.segmentalMode(),
    })
  );

  readonly activeCompositionReport = computed(() => this.compositionView()?.report ?? null);

  /** Piezas del esquema corporal SVG. */
  readonly segmentalFigure = computed<SegmentalFigureItem[]>(() => {
    const leanMode = this.segmentalMode() === 'lean';
    return (this.compositionView()?.segments ?? []).map(seg => {
      const geo = SEGMENT_GEOMETRY[seg.segment];
      const lbl = SEGMENT_LABEL[seg.segment];
      const fatPctText = seg.fatPct != null ? `${seg.fatPct.toFixed(1)} %` : '—';
      return {
        id: seg.segment,
        ...geo,
        labelX: lbl.x,
        labelY: lbl.y,
        labelAnchor: lbl.anchor,
        valueText: leanMode
          ? seg.leanMassKg.toFixed(1)
          : seg.fatPct != null ? `${seg.fatPct.toFixed(1)}%` : '—',
        onTrunk: seg.segment === 'TRUNK',
        color: SEGMENT_COLOR[seg.tone],
        title: leanMode
          ? `${seg.label}: ${seg.leanMassKg.toFixed(2)} kg`
          : `${seg.label}: ${fatPctText} · ${seg.fatMassKg.toFixed(2)} kg`,
        estimatedMass: seg.estimatedMass
      };
    });
  });

  editingGuidelines = signal(false);
  savingGuidelines = signal(false);
  editBreakfast = signal('');
  editLunch = signal('');
  editSnack = signal('');
  editObservations = signal('');

  saveStatus = signal<'idle' | 'saving' | 'saved' | 'error'>('idle');
  private readonly saveSubject = new Subject<void>();
  private saveSub?: Subscription;
  private lastSavedPayload = '';
  private savedStatusTimeout?: ReturnType<typeof setTimeout>;

  editProfileData = signal<Partial<UserTenantProfileDto>>({});

  /**
   * Objetivo diario de agua del paciente en ml. `null` = el del centro.
   * Se reenvía siempre en el `PUT` del perfil (es un reemplazo completo).
   */
  readonly waterGoalValue = computed<number | null>(() => this.editProfileData().waterGoalMl ?? null);

  onWaterGoalChange(value: number | string | null) {
    const raw = typeof value === 'string' ? value.trim() : value;
    let parsed: number | null = null;
    if (raw !== '' && raw !== null && raw !== undefined) {
      const numeric = Number(raw);
      if (Number.isFinite(numeric)) parsed = Math.round(Math.min(10000, Math.max(1, numeric)));
    }
    this.editProfileData.update(data => ({ ...data, waterGoalMl: parsed }));
    this.saveStatus.set('saving');
    this.saveSubject.next();
  }

  onWaterGoalBlur() {
    this.persistProfile();
  }

  /** Nº de antecedentes marcados como activos (contador de la tarjeta). */
  readonly activeChecklistCount = computed(() =>
    this.checklistFields.filter(field => this.getChecklistValue(field.id)).length
  );

  getChecklistValue(field: string): boolean {
    const data = this.editProfileData() as Record<string, unknown>;
    return Boolean(data[field]);
  }

  onCheckboxToggle(field: string, value: boolean) {
    this.editProfileData.update(d => ({ ...d, [field]: value }));
    this.persistProfile();
  }

  getChecklistNotes(field: string): string {
    const data = this.editProfileData() as Record<string, unknown>;
    const value = data[field];
    return typeof value === 'string' ? value : '';
  }

  onNotesChange(field: string, value: string) {
    this.editProfileData.update(d => ({ ...d, [field]: value || null }));
    this.saveStatus.set('saving');
    this.saveSubject.next();
  }

  onNotesBlur() {
    this.persistProfile();
  }

  persistProfile() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.canManagePatientProfile()) return;

    // Sin el GET previo no hay forma de reenviar `waterGoalMl` y el backend
    // borraría el objetivo en este `PUT` (reemplazo completo): no se guarda.
    const current = this.patientProfile();
    if (!current) return;

    const data = this.editProfileData();
    const request: UserTenantProfileDto = {
      ...current,
      ...data,
      // Explícito por el breaking change: nunca se omite el campo.
      waterGoalMl: data.waterGoalMl !== undefined ? data.waterGoalMl : current.waterGoalMl ?? null,
    } as UserTenantProfileDto;

    const serialized = JSON.stringify(request);
    if (serialized === this.lastSavedPayload) {
      if (this.saveStatus() === 'saving') {
        this.saveStatus.set('idle');
      }
      return;
    }

    this.saveStatus.set('saving');
    this.userTenantRoleService.updatePatientProfile(tenantId, this.userId, request).subscribe({
      next: (updatedProfile) => {
        this.lastSavedPayload = serialized;
        this.patientProfile.set(updatedProfile || request);
        this.saveStatus.set('saved');

        if (this.savedStatusTimeout) {
          clearTimeout(this.savedStatusTimeout);
        }
        this.savedStatusTimeout = setTimeout(() => {
          if (this.saveStatus() === 'saved') {
            this.saveStatus.set('idle');
          }
        }, 3000);
      },
      error: () => {
        this.saveStatus.set('error');
        this.notify.error(
          this.transloco.translate('patient_profile.save_error'),
          this.transloco.translate('common.error')
        );
      }
    });
  }

  camelToSnake(str: string): string {
    return str.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`).replace(/^_/, '');
  }

  patientEvents = signal<PatientEventDto[]>([]);
  loadingEvents = signal(false);

  private readonly baseCalendarOptions: CalendarOptions = {
    plugins: [dayGridPlugin, interactionPlugin],
    initialView: 'dayGridMonth',
    headerToolbar: {
      left: 'prev,next today',
      center: 'title',
      right: 'dayGridMonth'
    },
    locales: [esLocale],
    locale: 'es',
    height: 'auto',
    firstDay: 1,
    editable: false,
    selectable: false,
  };

  calendarOptions = computed<CalendarOptions>(() => ({
    ...this.baseCalendarOptions,
    eventClick: (info: EventClickArg) => this.handlePatientEventClick(info),
    datesSet: (info: DatesSetArg) => this.onPatientEventDatesSet(info),
    events: this.patientEvents().map(e => ({
      id: e.id,
      title: e.title,
      start: e.startTime,
      allDay: true,
      backgroundColor: hexToRgba(themePrimary(), 0.12),
      borderColor: themePrimary(),
      textColor: cssColor('--ink', '#1f1d1a'),
      extendedProps: {
        description: e.description,
        startTime: e.startTime
      }
    })),
  }));

  /** Pestaña elegida. Si deja de estar disponible (permisos), manda la primera. */
  private readonly selectedTabId = signal('profile');
  /** Última pestaña abierta en cada sección, para volver a ella al cambiar de sección. */
  private readonly lastTabInSection = new Map<PatientFileGroupId, string>();

  /** Tab solicitado por `?tab=` (lo usa el asistente para abrir una sección). */
  private pendingTabId: string | null = null;
  private tabSub?: Subscription;

  /**
   * Asignación que debe abrirse en la pestaña Formularios. La usa la
   * notificación `FORM_COMPLETED` (`?tab=forms&assignment=<id>`).
   */
  readonly formsAssignmentId = signal<string | null>(null);

  protected readonly tabs = computed(() => {
    const items: PatientFileTab[] = [];

    items.push({ id: 'profile', label: 'users.tab_profile', icon: 'fa-solid fa-user' });
    items.push({ id: 'measurements', label: 'users.tab_measurements', icon: 'fa-solid fa-chart-line' });
    items.push({ id: 'body_composition', label: 'users.tab_body_composition', defaultValue: 'Composición Corporal', icon: 'fa-solid fa-child' });
    items.push({ id: 'menus', label: 'users.tab_menus', icon: 'fa-solid fa-utensils' });
    items.push({ id: 'water', label: 'users.tab_water', defaultValue: 'Agua', icon: 'fa-solid fa-droplet' });

    if (this.canViewPatientProfile()) {
      items.push({ id: 'patient_profile', label: 'users.tab_patient_profile', icon: 'fa-solid fa-notes-medical' });
      items.push({ id: 'fixed_guidelines', label: 'users.tab_fixed_guidelines', icon: 'fa-solid fa-apple-whole' });
    }

    if (this.canViewPatientEvents()) {
      items.push({ id: 'patient_events', label: 'users.tab_patient_events', icon: 'fa-solid fa-calendar-days' });
    }

    if (this.canViewPatientDiary()) {
      items.push({ id: 'diary', label: 'users.tab_diary', icon: 'fa-solid fa-clipboard-check' });
    }

    if (this.canViewAppointments()) {
      items.push({ id: 'appointments', label: 'appointments.history_title', icon: 'fa-solid fa-clock-rotate-left' });
    }

    if (this.canViewConsent()) {
      items.push({ id: 'consent', label: 'consent.tab_label', icon: 'fa-solid fa-file-signature' });
    }

    if (this.canViewForms()) {
      items.push({ id: 'forms', label: 'forms.tab_label', icon: 'fa-solid fa-clipboard-question' });
    }

    return items;
  });

  activeTabId = computed(() => {
    const selected = this.selectedTabId();
    const tabs = this.tabs();
    return tabs.some((tab) => tab.id === selected) ? selected : (tabs[0]?.id ?? 'profile');
  });

  /** Las pestañas agrupadas por tarea (ver `patient-file-sections.ts`). */
  protected readonly sections = computed(() => groupPatientTabs(this.tabs()));
  protected readonly activeSection = computed<PatientFileSection | undefined>(
    () => sectionOf(this.sections(), this.activeTabId()) ?? this.sections()[0],
  );
  protected readonly activeSectionIndex = computed(() =>
    Math.max(0, this.sections().findIndex((section) => section.id === this.activeSection()?.id)),
  );
  protected readonly activeSubTabIndex = computed(() =>
    Math.max(0, this.activeSection()?.tabs.findIndex((tab) => tab.id === this.activeTabId()) ?? 0),
  );

  /** Abre una pestaña y la recuerda para este paciente y para su sección. */
  selectTab(tabId: string): void {
    this.selectedTabId.set(tabId);
    const section = sectionOf(this.sections(), tabId);
    if (section) this.lastTabInSection.set(section.id, tabId);
    rememberTab(this.userId, tabId);
  }

  /** Al cambiar de sección se vuelve a la pestaña que se dejó abierta en ella. */
  selectSection(index: number): void {
    const section = this.sections()[index];
    if (!section) return;
    const last = this.lastTabInSection.get(section.id);
    const tab = section.tabs.find((candidate) => candidate.id === last) ?? section.tabs[0];
    this.selectTab(tab.id);
  }

  /** Las pestañas de la sección, separadas por espacios: para `[data-mascot-section~=…]`. */
  protected sectionTabIds(section: { tabs: readonly PatientFileTab[] }): string {
    return section.tabs.map((tab) => tab.id).join(' ');
  }

  selectSubTab(index: number): void {
    const tab = this.activeSection()?.tabs[index];
    if (tab) this.selectTab(tab.id);
  }

  // Chart
  chartData: ChartConfiguration<'line'>['data'] | null = null;
  chartOptions: ChartConfiguration<'line'>['options'] | null = null;
  chartLoaded = signal(false);
  chartType = signal<'composition' | 'anthropometry'>('composition');
  readonly chartTypeOptions = [
    { label: 'Composición Corporal', value: 'composition' as const },
    { label: 'Antropometría', value: 'anthropometry' as const },
  ];
  private readonly COMPOSITION_FIELDS = new Set<string>(['weightKg', 'bmi', 'bodyFatPct', 'muscleMassPct', 'bodyWaterPct']);
  private readonly ANTHROPOMETRY_FIELDS = new Set<string>(['waistCm', 'chestCm', 'hipsCm', 'contourCm', 'armCm']);

  private _chartCanvasEl?: ElementRef<HTMLCanvasElement>;

  @ViewChild('chartCanvas') set chartCanvasEl(el: ElementRef<HTMLCanvasElement> | undefined) {
    this._chartCanvasEl = el;
    if (el) this.renderChartIfReady();
  }

  private chartInstance: Chart | null = null;

  // Table pagination
  page = signal(0);
  size = signal(25);

  protected readonly formatInstant = formatInstant;
  protected readonly formatInstantWithTime = formatInstantWithTime;
  protected readonly formatInstantShort = formatInstantShort;

  /**
   * Cuánto cambió el peso respecto de la toma anterior con peso, entre las
   * cargadas. `null` si no hay con qué comparar.
   */
  protected readonly weightDeltas = computed(() => {
    const withWeight = this.measurements()
      .filter((m) => m.weightKg != null)
      .sort((a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime());
    const deltas = new Map<string, number>();
    withWeight.forEach((m, index) => {
      const previous = withWeight[index + 1];
      if (previous) deltas.set(m.id, Math.round((m.weightKg! - previous.weightKg!) * 10) / 10);
    });
    return deltas;
  });

  /**
   * Los valores secundarios de una toma que tienen dato. En móvil se pintaban
   * los nueve campos aunque estuvieran vacíos y la página pasaba de 4000 px.
   */
  protected measurementDetails(m: BodyMeasurementDto): { label: string; value: number }[] {
    const fields: [string, number | null | undefined][] = [
      ['measurements.bmi', m.bmi],
      ['measurements.body_fat', m.bodyFatPct],
      ['measurements.muscle_mass', m.muscleMassPct],
      ['measurements.body_water', m.bodyWaterPct],
      ['measurements.visceral_fat', m.visceralFatLevel],
      ['measurements.waist', m.waistCm],
    ];
    return fields.flatMap(([label, value]) => (value == null ? [] : [{ label, value }]));
  }

  getInitials(user: AppUserDto): string {
    const first = (user.firstName ?? '').trim();
    const last = (user.lastName ?? '').trim();
    const initials = `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
    return initials || '?';
  }

  /** Abre (o crea, si no existe) el chat 1:1 con este paciente. */
  openChat(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.user()?.id;
    if (!tenantId || !userId) return;

    this.chatThreads.create(tenantId, { patientId: userId }).subscribe({
      next: (thread) => void this.router.navigate(['/chat/threads', thread.id]),
    });
  }

  getRoleLabel(user: AppUserDto): string {
    if (user.roleName) return user.roleName;
    const tenantId = this.tenantCtx.currentTenantId();
    const membership = user.memberships?.find(m => m.tenantId === tenantId);
    return membership?.roleCode || 'DESCONOCIDO';
  }

  ngOnInit() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (tenantId) {
      this.tenantBrandingService.getBranding(tenantId).subscribe({
        next: (branding) => this.aiEnabled.set(branding.aiEnabled === true),
        error: () => this.aiEnabled.set(false)
      });
    }

    this.userId = this.route.snapshot.paramMap.get('id') || '';

    // El asistente abre secciones con `?tab=`; si ya estamos en la ficha y sólo
    // cambia el query param, hay que aplicarlo sin esperar a recargar el usuario.
    this.tabSub = this.route.queryParamMap.subscribe(params => {
      const tabId = params.get('tab');
      this.pendingTabId = tabId;
      this.formsAssignmentId.set(params.get('assignment'));
      if (!tabId) return;
      if (this.user()) this.applyPendingTab();
    });

    if (this.userId) {
      this.loadUser();
    }

    this.saveSub = this.saveSubject.pipe(debounceTime(1000)).subscribe(() => {
      this.persistProfile();
    });
  }

  private onUserLoaded() {
    this.loadMeasurements(0, this.size());
    this.loadEvolution();
    this.loadMenuHistory();
    this.loadAppointments();
    if (this.canViewPatientProfile()) {
      this.loadPatientProfile();
    }
    if (this.canViewPatientEvents()) {
      this.loadPatientEvents();
    }
    // Sin sección pedida por URL, se vuelve a la última que se abrió con este paciente.
    if (!this.pendingTabId) {
      const remembered = rememberedTab(this.userId);
      if (remembered && this.tabs().some((tab) => tab.id === remembered)) this.selectTab(remembered);
    }
    this.applyPendingTab();
  }

  /**
   * Activa el tab pedido en `?tab=`. Se hace aquí y no en `ngOnInit` porque la
   * lista de tabs depende de permisos y del usuario ya cargado.
   */
  private applyPendingTab(): void {
    const tabId = this.pendingTabId;
    if (!tabId) return;
    this.pendingTabId = null;

    if (this.tabs().some(tab => tab.id === tabId)) this.selectTab(tabId);
  }

  private loadUser() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.loadingUser.set(true);
    this.userTenantRoleService.getUser(tenantId, this.userId).subscribe({
      next: (u) => {
        // Team members are no longer rendered here: send old links to the
        // dedicated staff file (activity, portfolio, admin actions).
        if (u.userType === 'STAFF') {
          this.loadingUser.set(false);
          this.router.navigate(['/staff', u.id], { replaceUrl: true });
          return;
        }

        this.user.set(u);
        this.loadingUser.set(false);
        this.onUserLoaded();
        this.loadAssignedNutritionist(u);
      },
      error: () => this.loadingUser.set(false)
    });
  }

  private loadAssignedNutritionist(user: AppUserDto) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !user.email) return;

    this.userTenantRoleService.getUsersByTenant(tenantId, { search: user.email, size: 5 }).subscribe({
      next: (res) => {
        const match = (res.content || []).find(u => u.id === user.id);
        this.assignedNutritionist.set({
          id: match?.assignedNutritionistId ?? null,
          name: match?.assignedNutritionistName ?? null
        });
        // `GET /users/{id}` devuelve `AppUser_Full`; los campos clínicos viven en
        // `TenantUserDto`, así que se completan desde el listado del tenant.
        if (match) {
          this.user.update(current => current ? {
            ...current,
            clinicalStatus: match.clinicalStatus ?? current.clinicalStatus,
            clinicalStatusReason: match.clinicalStatusReason ?? current.clinicalStatusReason,
            clinicalStatusChangedAt: match.clinicalStatusChangedAt ?? current.clinicalStatusChangedAt,
            joinedAt: match.joinedAt ?? current.joinedAt,
            lastVisitDate: match.lastVisitDate ?? current.lastVisitDate,
            lastNoShowDate: match.lastNoShowDate ?? current.lastNoShowDate,
            nextAppointmentDate: match.nextAppointmentDate ?? current.nextAppointmentDate,
          } : current);
        }
      }
    });
  }

  loadMeasurements(page: number, size: number) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.loadingMeasurements.set(true);
    this.page.set(page);
    this.size.set(size);
    this.measurementService.list(tenantId, this.userId, page, size, undefined, this.pendingOnly()).subscribe({
      next: (res: Page<BodyMeasurementDto>) => {
        this.measurements.set(res.content || []);
        this.totalRecords.set(res.page?.totalElements || 0);
        this.loadingMeasurements.set(false);
      },
      error: () => this.loadingMeasurements.set(false)
    });
  }

  /** Alterna entre "todas las mediciones" y "solo pendientes de revisión". */
  togglePendingOnly() {
    this.pendingOnly.update(value => !value);
    this.loadMeasurements(0, this.size());
  }

  /** Clave de traducción + tono del estado de origen de una toma (tabla y tarjetas). */
  measurementStatus(measurement: BodyMeasurementDto | MeasurementPoint) {
    if (isPendingReview(measurement)) {
      return { key: 'measurements.origin_patient_pending', params: undefined, toneClass: 'text-warn-text' };
    }
    if (measurementOrigin(measurement) === 'PATIENT') {
      const correctedBy = actorName(measurement.modifiedBy);
      if (this.correction(measurement) && correctedBy) {
        return {
          key: 'measurements.origin_patient_corrected',
          params: { name: correctedBy },
          toneClass: 'text-surface-400'
        };
      }
      return { key: 'measurements.origin_patient_reviewed', params: undefined, toneClass: 'text-surface-400' };
    }
    return { key: 'measurements.origin_professional', params: undefined, toneClass: 'text-surface-400' };
  }

  /** `true` si la toma del paciente la corrigió después el staff. */
  correction(measurement: BodyMeasurementDto | MeasurementPoint): boolean {
    return measurementOrigin(measurement) === 'PATIENT' && !!measurement.modifiedAt;
  }

  canReview(measurement: BodyMeasurementDto): boolean {
    return this.canManageUsers() && isPendingReview(measurement);
  }

  /** `POST /measurements/{id}/review`: saca la toma de la cola de pendientes. */
  markAsReviewed(measurement: BodyMeasurementDto) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.reviewingMeasurementId.set(measurement.id);
    this.measurementService.reviewMeasurement(tenantId, this.userId, measurement.id).subscribe({
      next: () => {
        this.reviewingMeasurementId.set(null);
        this.notify.success(
          this.transloco.translate('notifications.measurement_reviewed'),
          this.transloco.translate('common.success')
        );
        this.loadMeasurements(this.page(), this.size());
        this.loadEvolution();
      },
      error: () => {
        this.reviewingMeasurementId.set(null);
        this.notify.error(
          this.transloco.translate('measurements.review_error'),
          this.transloco.translate('common.error')
        );
      }
    });
  }

  prevPage() {
    if (this.page() > 0) {
      this.loadMeasurements(this.page() - 1, this.size());
    }
  }

  nextPage() {
    if ((this.page() + 1) * this.size() < this.totalRecords()) {
      this.loadMeasurements(this.page() + 1, this.size());
    }
  }


  private loadEvolution() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.measurementService.getEvolution(tenantId, this.userId).subscribe({
      next: (history) => {
        this.measurementHistory.set(history);
        this.buildChart(history);
      }
    });
  }

  private buildChart(history: MeasurementHistoryDto) {
    const points = history.points;
    if (!points || points.length === 0) {
      this.chartLoaded.set(false);
      return;
    }

    const sorted = [...points].reverse();
    const labels = sorted.map(p => {
      const d = new Date(p.measuredAt);
      return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short' });
    });

    const selectedFields = this.chartType() === 'composition' ? this.COMPOSITION_FIELDS : this.ANTHROPOMETRY_FIELDS;
    const primaryField = this.chartType() === 'composition' ? 'weightKg' : 'waistCm';
    const pctFields = new Set<string>(['bmi', 'bodyFatPct', 'bodyWaterPct', 'muscleMassPct']);
    const kgFields = new Set<string>(['weightKg']);
    const cmFields = new Set<string>(['waistCm', 'chestCm', 'hipsCm', 'contourCm', 'armCm']);

    const unitFor = (field: string): string => {
      if (kgFields.has(field)) return ' kg';
      if (pctFields.has(field)) return field === 'bmi' ? '' : ' %';
      if (cmFields.has(field)) return ' cm';
      return '';
    };

    const transloco = this.transloco;
    // Marca de origen por punto: rombo para las tomas del paciente, ámbar si
    // además están pendientes de revisión (fase 1B).
    const pointStyles = sorted.map(p => (measurementOrigin(p) === 'PATIENT' ? 'rectRot' : 'circle'));
    const renderedSeries = METRIC_SERIES
      .filter(series => selectedFields.has(series.field))
      .filter(series => sorted.some(p => p[series.field] != null));
    const kind = this.chartType();
    const datasets = renderedSeries
      .map(series => ({
        label: transloco.translate(series.label),
        data: sorted.map(p => p[series.field]),
        borderColor: series.color,
        backgroundColor: series.color, // Will be transformed to gradient in buildChartConfig
        yAxisID: this.chartType() === 'composition' && pctFields.has(series.field) ? 'y1' as const : 'y' as const,
        // Sólo línea. Encendidas: las que se eligieron en la leyenda (guardadas), o de partida sólo peso o cintura.
        fill: false,
        hidden: !isSeriesVisible(kind, series.field, primaryField),
        unit: unitFor(series.field),
        pointStyles,
        pointBackgroundColors: sorted.map(p => (isPendingReview(p) ? pendingReviewColor() : series.color)),
      }));

    const axisTitles = this.chartType() === 'composition'
      ? { y: 'kg', y1: '% / IMC' }
      : { y: 'cm' };

    const renderedFields = renderedSeries.map(series => series.field as string);
    const config = buildChartConfig(labels, datasets, axisTitles, {
      timestamps: sorted.map(p => new Date(p.measuredAt).getTime()),
      onLegendToggle: visible =>
        saveVisibleSeries(kind, renderedFields, visible.map(i => renderedFields[i]), [primaryField]),
    });
    this.chartData = config.data;
    this.chartOptions = config.options;
    this.chartLoaded.set(true);
    this.renderChartIfReady();
  }

  
  private renderChartIfReady() {
    if (!this.chartData || !this._chartCanvasEl) return;
    if (this.chartInstance) this.chartInstance.destroy();
    this.chartInstance = new Chart(this._chartCanvasEl.nativeElement, {
      type: 'line',
      data: this.chartData,
      options: this.chartOptions ?? undefined,
    });
  }

  setChartType(type: 'composition' | 'anthropometry') {
    this.chartType.set(type);
    const history = this.measurementHistory();
    if (history) {
      this.buildChart(history);
    }
  }

  private loadMenuHistory() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.loadingMenus.set(true);
    this.menuService.history(tenantId, this.userId).subscribe({
      next: (result) => {
        const menuList = result?.content ?? [];
        this.menus.set(menuList);
        const active = menuList.find(m => m.isActive || m.active);
        this.activeMenu.set(active || null);
        this.loadingMenus.set(false);
      },
      error: () => this.loadingMenus.set(false)
    });
  }

  /** Abre la ficha de detalle del menú desde el histórico. */
  viewMenuDetail(menu: Menu): void {
    this.router.navigate(['/menus', menu.id]);
  }

  toggleActiveMenu(menu: Menu) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.menuService.update(tenantId, menu.id, { isActive: !(menu.isActive || menu.active) }).subscribe(() => {
      this.notify.success(
        !(menu.isActive || menu.active)
          ? this.transloco.translate('menu_history.activated')
          : this.transloco.translate('menu_history.deactivated')
      );
      this.loadMenuHistory();
    });
  }

  deleteMenu(menu: Menu) {
    this.confirm.confirm({
      label: this.transloco.translate('common.attention'),
      content: this.transloco.translate('menu_history.delete_confirm', { name: menu.name }),
      yes: this.transloco.translate('common.yes'),
      no: this.transloco.translate('common.cancel'),
    }).subscribe((confirmed) => {
      if (!confirmed) return;

      const tenantId = this.tenantCtx.currentTenantId();
      if (!tenantId) return;

      this.menuService.delete(tenantId, menu.id).subscribe({
        next: () => {
          this.notify.success(this.transloco.translate('notifications.menu_deleted'));
          this.loadMenuHistory();
        },
        error: () => {
          this.notify.error(this.transloco.translate('common.error'));
        }
      });
    });
  }

  private loadPatientProfile() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.loadingProfile.set(true);
    this.userTenantRoleService.getPatientProfile(tenantId, this.userId).subscribe({
      next: (profile) => {
        this.patientProfile.set(profile);
        this.editProfileData.set({ ...(profile || {}) });
        this.lastSavedPayload = JSON.stringify(profile || {});
        this.loadingProfile.set(false);
      },
      error: () => this.loadingProfile.set(false)
    });
  }

  private loadPatientEvents(from?: string, to?: string) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.loadingEvents.set(true);
    this.patientEventService.getByPatient(tenantId, this.userId, from, to).subscribe({
      next: (result) => {
        this.patientEvents.set(result?.content ?? []);
        this.loadingEvents.set(false);
      },
      error: () => this.loadingEvents.set(false)
    });
  }

  private onPatientEventDatesSet(info: DatesSetArg) {
    const start = info.start.toISOString();
    const end = info.end.toISOString();
    this.loadPatientEvents(start, end);
  }

  handlePatientEventClick(info: EventClickArg) {
    const event = this.patientEvents().find(e => e.id === info.event.id);
    if (!event) return;

    if (this.canManagePatientEvents()) {
      this.confirm.confirm({
        content: this.transloco.translate('patient_events.delete_confirm'),
        label: event.title,
        yes: this.transloco.translate('common.delete'),
        no: this.transloco.translate('patient_events.edit_event'),
      }).subscribe((accepted) => {
        if (accepted) {
          this.deletePatientEvent(event);
        } else {
          this.showEventFormDialog(event);
        }
      });
    }
  }

  showEventFormDialog(event?: PatientEventDto) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.modal.open(PatientEventFormDialog, {
      label: this.transloco.translate(event ? 'patient_events.edit_event' : 'patient_events.new_event'),
      size: 's',
      data: { event, userId: this.userId }
    }).subscribe(() => {
      this.loadPatientEvents();
    });
  }

  private deletePatientEvent(event: PatientEventDto) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.patientEventService.delete(tenantId, event.id).subscribe({
      next: () => {
        this.notify.success(this.transloco.translate('patient_events.delete_success'), this.transloco.translate('common.success'));
        this.loadPatientEvents();
      },
      error: () => {
        this.notify.error(this.transloco.translate('patient_events.delete_error'), this.transloco.translate('common.error'));
      }
    });
  }

  private loadAppointments() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.canViewAppointments()) return;
    this.loadingAppointments.set(true);
    this.appointmentService.getByPatient(tenantId, this.userId).subscribe({
      next: (res) => {
        // Historial de citas: de la más reciente a la más antigua.
        const sorted = [...(res?.content ?? [])].sort(
          (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
        );
        this.appointments.set(sorted);
        this.loadingAppointments.set(false);
      },
      error: () => this.loadingAppointments.set(false)
    });
  }

  getStatusLabel(status: string): string {
    const key = `appointments.status_${status.toLowerCase()}`;
    return this.transloco.translate(key);
  }

  getStatusSeverity(status: string): 'success' | 'info' | 'warn' | 'secondary' {
    switch (status) {
      case 'SCHEDULED': return 'info';
      case 'COMPLETED': return 'success';
      case 'CANCELLED': return 'secondary';
      case 'NO_SHOW': return 'warn';
      case 'PROPOSED': return 'warn';
      default: return 'info';
    }
  }

  /** Apariencia de `tuiBadge` para el estado de una cita. */
  getStatusAppearance(status: string): 'info' | 'positive' | 'neutral' | 'warning' {
    switch (status) {
      case 'COMPLETED': return 'positive';
      case 'CANCELLED': return 'neutral';
      case 'NO_SHOW': return 'warning';
      case 'PROPOSED': return 'warning';
      case 'SCHEDULED': return 'info';
      default: return 'info';
    }
  }

  /** Color del punto de la línea de tiempo del historial de citas. */
  timelineDotClass(status: string): string {
    switch (status) {
      case 'COMPLETED': return 'border-ok bg-ok';
      case 'NO_SHOW': return 'border-err bg-err';
      case 'SCHEDULED':
      case 'PROPOSED': return 'border-accent bg-surface';
      default: return 'border-line-strong bg-surface';
    }
  }

  /** Resumen de asistencia del historial de citas. */
  readonly appointmentsMeta = computed(() => {
    const list = this.appointments();
    const attended = list.filter(a => a.status === 'COMPLETED').length;
    const missed = list.filter(a => a.status === 'NO_SHOW').length;
    const past = attended + missed;
    return { attended, missed, past, rate: past ? Math.round((attended / past) * 100) : 0 };
  });

  startEditGuidelines() {
    const profile = this.patientProfile();
    this.editBreakfast.set(profile?.breakfast ?? '');
    this.editLunch.set(profile?.lunch ?? '');
    this.editSnack.set(profile?.snack ?? '');
    this.editObservations.set(profile?.observations ?? '');
    this.editingGuidelines.set(true);
  }

  cancelEditGuidelines() {
    this.editingGuidelines.set(false);
  }

  saveGuidelines() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    const profile = this.patientProfile();
    if (!profile) return;

    this.savingGuidelines.set(true);
    const request: UserTenantProfileDto = {
      ...profile,
      breakfast: this.editBreakfast() || null,
      lunch: this.editLunch() || null,
      snack: this.editSnack() || null,
      observations: this.editObservations() || null
    };
    this.userTenantRoleService.updatePatientProfile(tenantId, this.userId, request).subscribe({
      next: () => {
        this.savingGuidelines.set(false);
        this.editingGuidelines.set(false);
        this.notify.success(this.transloco.translate('notifications.guidelines_saved'), this.transloco.translate('common.success'));
        this.loadPatientProfile();
      },
      error: () => {
        this.savingGuidelines.set(false);
        this.notify.error(this.transloco.translate('notifications.guidelines_error'), this.transloco.translate('common.error'));
      }
    });
  }

  showBoneMassDialog() {
    const currentBoneMass = this.patientProfile()?.boneMassKg ?? null;
    this.modal.open<boolean, BoneMassDialogInput>(BoneMassDialog, {
      label: this.transloco.translate('measurements.bone_mass_dialog_title'),
      size: 's',
      data: {
        userId: this.userId,
        boneMassKg: currentBoneMass,
        currentProfile: this.patientProfile()
      }
    }).subscribe((saved) => {
      if (saved) {
        this.loadPatientProfile();
      }
    });
  }

  calculateBodyComposition() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.userId) return;

    this.calculatingComposition.set(true);
    this.measurementService.calculateComposition(tenantId, this.userId).subscribe({
      next: () => {
        this.calculatingComposition.set(false);
        this.notify.success(
          this.transloco.translate('measurements.composition_calculated'),
          this.transloco.translate('common.success')
        );
        this.loadPatientProfile();
        this.loadMeasurements(this.page(), this.size());
        this.loadEvolution();
        this.loadUser();
      },
      error: () => {
        this.calculatingComposition.set(false);
        this.notify.error(
          this.transloco.translate('measurements.composition_calc_error'),
          this.transloco.translate('common.error')
        );
      }
    });
  }

  downloadCompositionPdf() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.userId) return;

    this.downloadingCompositionPdf.set(true);
    this.measurementService.downloadCompositionPdf(tenantId, this.userId).subscribe({
      next: (blob) => {
        this.downloadingCompositionPdf.set(false);
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      },
      error: (err: HttpErrorResponse) => {
        this.downloadingCompositionPdf.set(false);
        this.handleCompositionPdfError(err);
      }
    });
  }

  /**
   * Descarga el informe PDF de **una** medición concreta del histórico, no el de
   * la última. Mismo manejo de errores que `downloadCompositionPdf()`; el nombre
   * sugerido lleva la fecha de la toma.
   */
  downloadMeasurementPdf(measurement: BodyMeasurementDto) {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.userId || !measurement?.id) return;

    this.downloadingMeasurementPdfId.set(measurement.id);
    this.measurementService.downloadMeasurementPdf(tenantId, this.userId, measurement.id).subscribe({
      next: (blob) => {
        this.downloadingMeasurementPdfId.set(null);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `composicion-corporal-${this.measurementFileDate(measurement.measuredAt)}.pdf`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      },
      error: (err: HttpErrorResponse) => {
        this.downloadingMeasurementPdfId.set(null);
        this.handleCompositionPdfError(err);
      }
    });
  }

  /** `YYYY-MM-DD` para el nombre del fichero del informe. */
  private measurementFileDate(measuredAt: string): string {
    const date = new Date(measuredAt);
    if (Number.isNaN(date.getTime())) return 'medicion';
    return date.toISOString().slice(0, 10);
  }

  private handleCompositionPdfError(err: HttpErrorResponse) {
    const fallback = () => this.notify.error(
      this.transloco.translate('measurements.pdf_generic_error'),
      this.transloco.translate('common.error')
    );

    if (!(err.error instanceof Blob)) {
      fallback();
      return;
    }

    err.error.text().then((text: string) => {
      try {
        const parsed = JSON.parse(text) as { error?: string };
        this.notify.error(
          this.transloco.translate(this.mapCompositionPdfErrorKey(parsed.error)),
          this.transloco.translate('common.error')
        );
      } catch {
        fallback();
      }
    }).catch(fallback);
  }

  private mapCompositionPdfErrorKey(message?: string): string {
    switch (message) {
      case 'Tenant not found': return 'measurements.pdf_error_tenant_not_found';
      case 'User not found': return 'measurements.pdf_error_user_not_found';
      case 'Measurement not found': return 'measurements.pdf_error_measurement_not_found';
      case 'Body composition data unavailable': return 'measurements.pdf_error_composition_unavailable';
      default: return 'measurements.pdf_generic_error';
    }
  }

  /** `true` si el valor no se midió en esta toma sino que se heredó de una anterior. */
  isCarriedForward(source?: MeasurementSource | null): boolean {
    return source === 'CARRIED_FORWARD';
  }

  /** Clave i18n del texto de procedencia; `null` cuando el valor es de la propia toma. */
  sourceLabelKey(source?: MeasurementSource | null): string | null {
    switch (source) {
      case 'CARRIED_FORWARD': return 'measurements.source_carried_forward';
      case 'ESTIMATED': return 'measurements.source_estimated';
      case 'NOT_AVAILABLE': return 'measurements.source_not_available';
      default: return null;
    }
  }

  /** Detalle para el tooltip de un valor heredado: fecha de origen, o el perfil del paciente. */
  carriedFromTooltip(source?: MeasurementSource | null, carriedFrom?: string | null): string {
    if (source !== 'CARRIED_FORWARD') return '';
    return carriedFrom
      ? this.transloco.translate('measurements.source_carried_from', { date: this.formatInstantWithTime(carriedFrom) })
      : this.transloco.translate('measurements.source_carried_from_profile');
  }

  /** El aviso del IMC no puede ir siempre en verde: sobrepeso y obesidad no son un éxito. */
  bmiNoteClasses(): string {
    switch (this.compositionView()?.bmiBadge) {
      case 'positive': return 'bg-ok-soft text-ok';
      case 'info': return 'bg-info/5 text-info';
      case 'warning': return 'bg-warn-soft text-warn-text';
      default: return 'bg-err-soft text-err-text';
    }
  }

  bmiNoteIcon(): string {
    switch (this.compositionView()?.bmiBadge) {
      case 'positive': return 'fa-solid fa-circle-check';
      case 'info': return 'fa-solid fa-circle-info';
      default: return 'fa-solid fa-triangle-exclamation';
    }
  }

  /** Clase de la marca de una celda según su tono clínico. */
  toneClass(tone: ReportTone): string {
    return TONE_CLASS[tone];
  }

  showRegisterDialog() {
    this.modal.open(MeasurementFormDialog, {
      label: this.transloco.translate('measurements.register'),
      size: 'l',
      data: { userId: this.userId }
    }).subscribe(() => {
      this.notify.success(this.transloco.translate('notifications.measurement_registered'), this.transloco.translate('common.success'));
      this.loadMeasurements(0, this.size());
      this.loadEvolution();
      this.loadPatientProfile();
    });
  }

  editMeasurement(measurement: BodyMeasurementDto) {
    this.modal.open(MeasurementFormDialog, {
      label: this.transloco.translate('measurements.edit'),
      size: 'l',
      data: { userId: this.userId, measurement }
    }).subscribe(() => {
      this.notify.success(this.transloco.translate('notifications.measurement_updated'), this.transloco.translate('common.success'));
      // Se recarga la página actual, no la primera, para no sacar al usuario de donde estaba.
      this.loadMeasurements(this.page(), this.size());
      this.loadEvolution();
      this.loadPatientProfile();
    });
  }

  uploadMenuOcr() {
    this.modal.open<Menu, { user?: AppUserDto | null }>(MenuUploadDialog, {
      label: this.transloco.translate('templates.upload_ocr'),
      size: 'l',
      data: { user: this.user() }
    }).subscribe((createdMenu) => {
      this.notify.success(this.transloco.translate('notifications.menu_created'));
      this.loadMenuHistory();
      if (createdMenu?.id) {
        this.router.navigate(['/menus', createdMenu.id]);
      }
    });
  }

  showCreateMenuDialog() {
    this.modal.open(MenuFormDialog, {
      label: this.transloco.translate('menu_history.create_menu_dialog'),
      size: 's',
      data: { userId: this.userId }
    }).subscribe(() => {
      this.notify.success(this.transloco.translate('notifications.menu_created'));
      this.loadMenuHistory();
    });
  }

  showAssignTemplateDialog() {
    this.modal.open(AssignMenuTemplateDialog, {
      label: this.transloco.translate('menu_history.assign_template_dialog'),
      size: 's',
      data: { userId: this.userId }
    }).subscribe(() => {
      this.notify.success(this.transloco.translate('notifications.template_assigned'));
      this.loadMenuHistory();
    });
  }

  showEditDialog() {
    const current = this.user();
    if (!current) return;
    this.modal.open(EditUserDialog, {
      label: this.transloco.translate('users.edit_user_title'),
      size: 'm',
      data: { user: current }
    }).subscribe(() => {
      this.loadUser();
    });
  }

  showClinicalStatusDialog() {
    const current = this.user();
    if (!current) return;

    this.modal.open<ClinicalStatusChangeDto | true, ClinicalStatusDialogInput>(ClinicalStatusDialog, {
      label: this.transloco.translate('clinical_status.change_title'),
      size: 'm',
      data: {
        patientId: current.id,
        patientName: `${current.firstName ?? ''} ${current.lastName ?? ''}`.trim() || current.email,
        currentStatus: current.clinicalStatus,
        currentReason: current.clinicalStatusReason,
      }
    }).subscribe((result) => {
      if (!result || result === true) return;
      this.user.update(user => user ? {
        ...user,
        clinicalStatus: result.clinicalStatus,
        clinicalStatusReason: result.reason,
        clinicalStatusChangedAt: result.changedAt,
      } : user);
    });
  }

  /**
   * Agendado desde la ficha (mismo `AppointmentFormDialog` del resto de la
   * app). El paciente de la ficha ya viene seleccionado; para un miembro del
   * equipo se agenda con él como profesional.
   */
  showNewAppointmentDialog() {
    const current = this.user();
    if (!current) return;

    const patientLabel = `${current.firstName ?? ''} ${current.lastName ?? ''}`.trim() || current.email;
    const adminId = this.authService.user()?.id;

    this.modal.open<boolean, { patientId?: string; patientLabel?: string; nutritionistId?: string }>(AppointmentFormDialog, {
      label: this.transloco.translate('appointments.schedule_new'),
      size: null,
      data: {
        patientId: current.id,
        patientLabel,
        nutritionistId: this.assignedNutritionist().id || adminId || undefined
      }
    }).subscribe((created) => {
      if (created) this.loadAppointments();
    });
  }

  /**
   * Reagenda la próxima cita con el mismo formulario que se usa para crear,
   * aprovechando la agenda del día que se muestra a la derecha.
   */
  showRescheduleDialog() {
    const appointment = this.nextAppointment();
    const current = this.user();
    if (!appointment) return;

    const patientLabel =
      appointment.patientName
      ?? (`${current?.firstName ?? ''} ${current?.lastName ?? ''}`.trim() || current?.email || '');

    this.modal.open<boolean, { appointment: AppointmentDto; patientId?: string; patientLabel?: string }>(AppointmentFormDialog, {
      label: this.transloco.translate('appointments.reschedule_title'),
      size: null,
      data: {
        appointment,
        patientId: appointment.patientId ?? current?.id,
        patientLabel
      }
    }).subscribe((changed) => {
      if (changed) this.loadAppointments();
    });
  }

  showAssignNutritionistDialog() {
    const current = this.user();
    if (!current) return;
    this.modal.open<AppUserDto | true, AssignNutritionistDialogInput>(AssignNutritionistDialog, {
      label: this.transloco.translate('users.assign_nutritionist_title'),
      size: 's',
      data: {
        patientId: current.id,
        patientName: `${current.firstName} ${current.lastName}`.trim(),
        assignedNutritionistId: this.assignedNutritionist().id
      }
    }).subscribe(() => {
      this.loadUser();
    });
  }

  resetPassword() {
    const currentUser = this.user();
    const tenantId = this.tenantCtx.currentTenantId();
    if (!currentUser || !tenantId) return;

    const name = `${currentUser.firstName || ''} ${currentUser.lastName || ''}`.trim() || currentUser.email || '';
    const email = currentUser.email || '';

    forkJoin({
      title: this.transloco.selectTranslate('users.reset_password_confirm_title').pipe(take(1)),
      msg: this.transloco.selectTranslate('users.reset_password_confirm_msg', { name, email }).pipe(take(1)),
      yes: this.transloco.selectTranslate('users.reset_password_confirm_btn').pipe(take(1)),
      no: this.transloco.selectTranslate('common.cancel').pipe(take(1))
    }).subscribe((texts) => {
      this.confirm.confirm({
        label: texts.title,
        content: texts.msg,
        yes: texts.yes,
        no: texts.no,
        size: 'm'
      }).subscribe((accepted) => {
        if (accepted) {
          this.isSendingResetPassword.set(true);
          this.userTenantRoleService.sendResetPassword(tenantId, currentUser.id).subscribe({
            next: () => {
              this.isSendingResetPassword.set(false);
              this.notify.success(
                this.transloco.translate('users.reset_password_success'),
                this.transloco.translate('common.success')
              );
            },
            error: () => {
              this.isSendingResetPassword.set(false);
              this.notify.error(
                this.transloco.translate('users.reset_password_error'),
                this.transloco.translate('common.error')
              );
            }
          });
        }
      });
    });
  }

  deleteMeasurement(measurement: BodyMeasurementDto) {
    const date = formatInstant(measurement.measuredAt);
    this.confirm.confirm({
      content: this.transloco.translate('measurements.delete_confirm_msg', { date }),
      label: this.transloco.translate('common.attention'),
      yes: this.transloco.translate('common.yes'),
      no: this.transloco.translate('common.cancel'),
    }).subscribe((accepted) => {
      if (accepted) {
        const tenantId = this.tenantCtx.currentTenantId();
        if (tenantId) {
          this.measurementService.delete(tenantId, this.userId, measurement.id).subscribe({
            next: () => {
              this.notify.success(this.transloco.translate('notifications.measurement_deleted'), this.transloco.translate('common.success'));
              this.loadMeasurements(this.page(), this.size());
              this.loadEvolution();
            }
           });
         }
       }
     });
   }

  ngOnDestroy() {
    if (this.chartInstance) {
      this.chartInstance.destroy();
      this.chartInstance = null;
    }
    if (this.saveSub) {
      this.saveSub.unsubscribe();
    }
    if (this.tabSub) {
      this.tabSub.unsubscribe();
    }
    if (this.savedStatusTimeout) {
      clearTimeout(this.savedStatusTimeout);
    }
  }
 }
