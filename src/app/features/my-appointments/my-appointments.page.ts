import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';

import { AppointmentService } from '../../core/api/services/appointment.api';
import { AppointmentDto } from '../../core/api/models/appointment.model';
import { appointmentErrorKey } from '../../core/api/appointment-errors';
import { NotificationStreamService } from '../../core/api/services/notification-stream.service';
import { BrandingStore } from '../../core/branding/branding.store';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import { ModalService, NotificationService } from '../../core/ui';
import { PageHeader } from '../../shared/ui/page-header';
import { EmptyState } from '../../shared/ui/empty-state';
import { QuickScheduleDialog, QuickScheduleDialogData } from '../appointments/quick-schedule.dialog';
import { CancelAppointmentDialog } from './cancel-appointment.dialog';
import {
  canCancel,
  canReschedule,
  groupAppointments,
  knownNutritionistId,
  statusAppearance,
  statusKey,
} from '../../shared/appointments/appointment-rules';

/**
 * «Mis citas» (`/my-appointments`), como en la app: próximas e historial,
 * pedir cita, reagendar y cancelar. En pausa o de alta todo es solo lectura.
 *
 * Pedir y reagendar usan el agendado rápido del panel (huecos realmente libres
 * de la agenda del nutricionista); lo que el paciente pide o mueve queda
 * `PROPOSED` hasta que el centro lo confirma.
 */
@Component({
  selector: 'app-my-appointments',
  standalone: true,
  imports: [DatePipe, NgTemplateOutlet, TranslocoDirective, TuiBadge, TuiButton, PageHeader, EmptyState],
  templateUrl: './my-appointments.page.html',
})
export default class MyAppointmentsPage implements OnInit {
  private readonly appointmentService = inject(AppointmentService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly modal = inject(ModalService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  private readonly branding = inject(BrandingStore);
  private readonly notificationStream = inject(NotificationStreamService);
  private readonly destroyRef = inject(DestroyRef);

  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  readonly appointments = signal<AppointmentDto[]>([]);
  readonly cancellingId = signal<string | null>(null);
  /** Plazo de cancelación vencido: se dice cómo contactar con el centro. */
  readonly cancelWindowExpired = signal(false);

  readonly canWrite = this.tenantCtx.canWriteOwnData;
  readonly groups = computed(() => groupAppointments(this.appointments()));
  readonly clinicPhone = computed(() => this.branding.branding()?.phone?.trim() || null);

  protected readonly statusKey = statusKey;
  protected readonly statusAppearance = statusAppearance;
  protected readonly canCancel = canCancel;
  protected readonly canReschedule = canReschedule;

  ngOnInit(): void {
    this.load();
    // El centro confirma, mueve o cancela y la lista se entera sin recargar.
    this.notificationStream.notifications$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((notification) => {
        if (notification.data?.type?.startsWith('APPOINTMENT_')) this.load(false);
      });
    this.notificationStream.reconnected$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(false));
  }

  load(showSpinner = true): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;
    if (showSpinner) this.state.set('loading');
    // 200 cubre de sobra el histórico de un paciente sin paginar en la UI.
    this.appointmentService.getByPatient(tenantId, userId, undefined, undefined, undefined, 0, 200).subscribe({
      next: (page) => {
        this.appointments.set(page?.content ?? []);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  requestAppointment(): void {
    this.modal
      .open<boolean, QuickScheduleDialogData>(QuickScheduleDialog, {
        label: this.transloco.translate('my_appointments.request'),
        size: 'l',
        data: { selfRequest: true, nutritionistId: knownNutritionistId(this.appointments()) ?? undefined },
      })
      .subscribe((done) => {
        if (done) this.load(false);
      });
  }

  reschedule(appointment: AppointmentDto): void {
    this.modal
      .open<boolean, QuickScheduleDialogData>(QuickScheduleDialog, {
        label: this.transloco.translate('appointments.reschedule_title'),
        size: 'l',
        data: { appointment },
      })
      .subscribe((done) => {
        if (done) this.load(false);
      });
  }

  cancel(appointment: AppointmentDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.modal
      .open<string>(CancelAppointmentDialog, {
        label: this.transloco.translate('my_appointments.cancel'),
        size: 's',
      })
      .subscribe((reason) => {
        if (reason === undefined) return;
        this.cancellingId.set(appointment.id);
        this.cancelWindowExpired.set(false);
        this.appointmentService.cancel(tenantId, appointment.id, reason).subscribe({
          next: () => {
            this.cancellingId.set(null);
            this.notify.success(this.transloco.translate('my_appointments.cancelled'));
            this.load(false);
          },
          error: (error: HttpErrorResponse) => {
            this.cancellingId.set(null);
            // Lo que ya no se puede cancelar suele haber cambiado de estado.
            this.load(false);
            const key = appointmentErrorKey(error);
            if (key === 'appointments.cancel_window_expired') {
              this.cancelWindowExpired.set(true);
              return;
            }
            this.notify.error(this.transloco.translate(key ?? 'my_appointments.cancel_error'));
          },
        });
      });
  }
}
