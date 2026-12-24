import { Component, inject, signal, computed, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { TuiButton, TuiTextfield, TuiLabel, TuiDropdown, TuiFilterByInputPipe, TuiNotification } from '@taiga-ui/core';
import { TuiTextarea, TuiInputDate, TuiInputTime, TuiComboBox, TuiDataListWrapper, TuiChevron, TuiChip, TuiBadge } from '@taiga-ui/kit';
import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import { injectContext } from '@taiga-ui/polymorpheus';
import type { TuiDialogContext } from '@taiga-ui/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';

import { AppointmentService } from '../../core/api/services/appointment.api';
import { AppointmentTypeService } from '../../core/api/services/appointment-type.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AppointmentDto, RescheduleAppointmentRequest } from '../../core/api/models/appointment.model';
import {
  ApiErrorLike,
  isOverlapConflict,
  resolveAppointmentError,
} from '../../core/api/appointment-errors';
import { NotificationService, ConfirmService, ModalService } from '../../core/ui';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { ScheduleAvailabilityService } from '../../core/api/services/schedule-availability.service';
import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import { appointmentStatusSurface } from '../assistant/mascot/fill/surfaces/appointment-status.surface';
import { AppointmentStatusChange, AppointmentStatusChangeService } from '../../shared/appointments/appointment-status-change';
import { currentDateLocale } from '../../shared/utils/date';
import { canClose } from '../../shared/appointments/appointment-rules';
import { WaitlistSuggestService } from './waitlist/waitlist-suggest.service';
import { AppointmentFormDialog, AppointmentFormDialogData } from './appointment-form.dialog';
import { describeRecurrence, recurrenceFromDto } from '../../shared/recurrence/recurrence';

@Component({
  selector: 'app-appointment-action-dialog',
  standalone: true,
  imports: [TuiNotification, TuiBadge, FormsModule, ReactiveFormsModule, TranslocoDirective, TuiButton, TuiTextarea, TuiTextfield, TuiInputDate, TuiInputTime, TuiLabel, TuiDropdown, TuiFilterByInputPipe, TuiComboBox, TuiDataListWrapper, TuiChevron, TuiChip],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './appointment-action.dialog.html'
})
export class AppointmentActionDialog implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly appointmentService = inject(AppointmentService);
  private readonly appointmentTypeService = inject(AppointmentTypeService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  private readonly permissionsService = inject(PermissionsService);
  private readonly scheduleAvailability = inject(ScheduleAvailabilityService);
  private readonly statusChange = inject(AppointmentStatusChangeService);
  private readonly waitlistSuggest = inject(WaitlistSuggestService);
  private readonly modal = inject(ModalService);

  canManage = computed(() => this.permissionsService.has('MANAGE_APPOINTMENTS'));
  /** Cancelar esta y las siguientes: solo citas activas de una serie (P9). */
  canCancelFollowing = computed(() =>
    this.canManage()
    && !!this.appointment.seriesId
    && (this.appointment.status === 'SCHEDULED' || this.appointment.status === 'PROPOSED')
  );
  /** Editar esta y las siguientes: mismas condiciones que cancelarlas. */
  canEditFollowing = computed(() => this.canCancelFollowing());
  /** Resumen legible de la regla de la serie («Cada semana el lunes, 10 veces»). */
  seriesSummary = signal<string | null>(null);
  /** Atendida / no asistió solo cuando la cita ya empezó. */
  canClose = computed(() => this.canManage() && canClose(this.appointment));

  readonly context = injectContext<TuiDialogContext<boolean, { appointment: AppointmentDto }>>();

  appointment: AppointmentDto = this.context.data.appointment;

  constructor() {
    // La mascota abre este diálogo para señalar el botón de estado que toca y
    // esperar a que lo pulse la persona: apuntarse es lo que le dice que se
    // abrió, y de qué cita.
    if (this.canManage()) {
      inject(MascotFillService).register(appointmentStatusSurface(() => this.appointment.id), {
        get: () => undefined,
        set: () => undefined,
      });
    }
  }

  appointmentTypes = signal<{ label: string; value: string }[]>([]);
  typeLabels = computed(() => this.appointmentTypes().map(t => t.label));
  typeStringify = (value: string): string => value;
  saving = signal(false);
  error = signal('');

  scheduleInfo = signal<string | null>(null);
  isHolidayDate = signal(false);
  isClosedDate = signal(false);
  availabilityLoaded = signal(false);

  form = this.fb.group({
    date: [null as TuiDay | null, Validators.required],
    time: [null as TuiTime | null, Validators.required],
    typeId: ['', Validators.required],
    notes: ['']
  });

  ngOnInit() {
    this.loadAppointmentTypes();
    this.prefillForm();
    this.loadSeriesSummary();

    this.scheduleAvailability.load().subscribe(() => {
      this.availabilityLoaded.set(true);
      this.updateScheduleInfo();
    });

    this.form.get('date')?.valueChanges.subscribe(() => {
      this.updateScheduleInfo();
    });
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
    this.error.set('');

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

  /** La regla solo la puede leer quien gestiona citas (`GET /series/{id}`). */
  private loadSeriesSummary() {
    const tenantId = this.tenantCtx.currentTenantId();
    const seriesId = this.appointment.seriesId;
    if (!tenantId || !seriesId || !this.canManage()) return;
    this.appointmentService.getSeries(tenantId, seriesId).subscribe({
      next: (series) => {
        if (!series.recurrence) return;
        this.seriesSummary.set(describeRecurrence(
          recurrenceFromDto(series.recurrence),
          new Date(series.firstStart),
          (key, params) => this.transloco.translate(key, params),
          currentDateLocale()
        ));
      },
      // Sin resumen la ficha sigue sirviendo: no se molesta con un error.
      error: () => this.seriesSummary.set(null),
    });
  }

  /**
   * «Esta y las siguientes»: abre el formulario de serie con la regla actual y
   * esta cita como primera fecha. Si se guarda, este diálogo se cierra también.
   */
  editFollowing() {
    const data: AppointmentFormDialogData = {
      followingOf: this.appointment,
      patientId: this.appointment.patientId ?? undefined,
      patientLabel: this.appointment.patientName ?? undefined,
    };
    this.modal.open<boolean, AppointmentFormDialogData>(AppointmentFormDialog, {
      label: this.transloco.translate('appointments.series_edit_following'),
      size: null,
      data,
    }).subscribe((changed) => {
      if (changed) {
        this.context.$implicit.next(true);
        this.context.$implicit.complete();
      }
    });
  }

  private loadAppointmentTypes() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.appointmentTypeService.getAll(tenantId).subscribe({
      next: (types) => {
        const mapped = (types || []).map(t => ({
          label: `${t.name} (${t.durationMinutes} min)`,
          value: t.id
        }));
        this.appointmentTypes.set(mapped);

        // Pre-seleccionar el label exacto (con duración) para que el combo
        // reconozca el tipo actualmente asignado a la cita.
        const matchingType = mapped.find(t => t.value === this.appointment.typeId);
        if (matchingType) {
          this.form.patchValue({ typeId: matchingType.label });
        }
      }
    });
  }

  private prefillForm() {
    const day = this.appointment.startTime ? TuiDay.fromLocalNativeDate(new Date(this.appointment.startTime)) : null;
    const time = this.appointment.startTime ? TuiTime.fromLocalNativeDate(new Date(this.appointment.startTime)) : null;
    this.form.patchValue({
      date: day,
      time,
      // Temporal hasta que carguen los tipos reales (con duración).
      typeId: this.appointment.typeName || '',
      notes: this.appointment.notes || ''
    });
  }

  submitReschedule() {
    if (this.form.invalid) return;

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    const raw = this.form.value;
    const day = raw.date as TuiDay | null;
    const time = raw.time as TuiTime | null;

    if (!day || !time) return;

    const dateStr = `${String(day.year).padStart(4, '0')}-${String(day.month + 1).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`;
    const timeStr = `${String(time.hours).padStart(2, '0')}:${String(time.minutes).padStart(2, '0')}`;
    const localDatetimeStr = `${dateStr}T${timeStr}`;

    const validationError = this.scheduleAvailability.validateAppointmentTime(localDatetimeStr);
    if (validationError) {
      this.error.set(validationError);
      return;
    }

    const startDate = day.toLocalNativeDate();
    startDate.setHours(time.hours, time.minutes, 0, 0);

    const selectedType = this.appointmentTypes().find(t => t.label === raw.typeId);
    if (!selectedType) {
      this.error.set('Por favor, selecciona un tipo válido de la lista.');
      return;
    }

    this.executeReschedule(tenantId, {
      startTime: startDate.toISOString(),
      typeId: selectedType.value,
      notes: raw.notes || undefined
    });
  }

  /**
   * Reschedules the appointment. When the new slot clashes with another one of
   * the same nutritionist, staff can confirm and retry once with
   * `allowOverlap: true`. Patients never see this option.
   */
  private executeReschedule(tenantId: string, request: RescheduleAppointmentRequest, allowOverlap = false): void {
    this.saving.set(true);
    this.error.set('');

    const payload: RescheduleAppointmentRequest = allowOverlap ? { ...request, allowOverlap: true } : request;

    this.appointmentService.reschedule(tenantId, this.appointment.id, payload).subscribe({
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

        if (allowOverlap || !isOverlapConflict(err) || !this.canManage()) {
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

  approveProposal() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.saving.set(true);
    this.appointmentService.reschedule(tenantId, this.appointment.id, {
      startTime: new Date(this.appointment.startTime).toISOString(),
      typeId: this.appointment.typeId || undefined,
      notes: this.appointment.notes || undefined
    }).subscribe({
      next: () => {
        this.notify.success('Cita aprobada y programada', this.transloco.translate('common.success'));
        this.context.$implicit.next(true);
        this.context.$implicit.complete();
      },
      error: () => {
        this.saving.set(false);
        this.notify.error('No se pudo aprobar la cita', this.transloco.translate('common.error'));
      }
    });
  }

  confirmCancel() {
    this.confirm.confirm({
      label: this.transloco.translate('appointments.cancel'),
      content: this.transloco.translate('appointments.cancel_confirm'),
      yes: this.transloco.translate('common.yes'),
      no: this.transloco.translate('common.no'),
    }).subscribe(confirmed => {
      if (confirmed) {
        this.updateStatus('CANCELLED');
      }
    });
  }

  confirmCancelFollowing() {
    this.confirm.confirm({
      label: this.transloco.translate('appointments.series_cancel_following'),
      content: this.transloco.translate('appointments.series_cancel_following_confirm'),
      yes: this.transloco.translate('common.yes'),
      no: this.transloco.translate('common.no'),
    }).subscribe(confirmed => {
      if (confirmed) this.cancelFollowing();
    });
  }

  private cancelFollowing() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.saving.set(true);
    this.error.set('');
    this.appointmentService.cancelFollowing(tenantId, this.appointment.id).subscribe({
      next: (cancelled) => {
        this.notify.success(
          this.transloco.translate('appointments.series_cancel_following_success', { n: cancelled.length }),
          this.transloco.translate('common.success')
        );
        this.context.$implicit.next(true);
        this.context.$implicit.complete();
      },
      error: (err) => {
        this.saving.set(false);
        this.error.set(resolveAppointmentError(err, 'appointments.series_cancel_following_error', (key) =>
          this.transloco.translate(key)));
      }
    });
  }

  markCompleted() {
    this.updateStatus('COMPLETED');
  }

  markNoShow() {
    this.updateStatus('NO_SHOW');
  }

  private updateStatus(status: AppointmentStatusChange) {
    this.saving.set(true);
    this.statusChange.changeStatus(this.appointment, status).subscribe((changed) => {
      if (!changed) {
        this.saving.set(false);
        return;
      }
      this.context.$implicit.next(true);
      this.context.$implicit.complete();
      // P10: el hueco que deja una cita cancelada puede ir a la lista de espera.
      if (status === 'CANCELLED' && this.canManage()) {
        this.waitlistSuggest.suggestAfterCancel(this.appointment);
      }
    });
  }

  formatDateTime(isoString: string): string {
    if (!isoString) return '—';
    const date = new Date(isoString);
    return date.toLocaleDateString(currentDateLocale(), {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }
}
