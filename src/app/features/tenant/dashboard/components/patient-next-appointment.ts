import { Component, DestroyRef, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { AppointmentService } from '../../../../core/api/services/appointment.api';
import { TenantContextService } from '../../../../core/tenant/tenant-context.service';
import { AuthService } from '../../../../core/auth/auth.service';
import { AppointmentDto } from '../../../../core/api/models/appointment.model';
import { ModalService } from '../../../../core/ui';
import { nextAppointment as findNextAppointment } from '../../../../shared/appointments/appointment-rules';
import { NotificationStreamService } from '../../../../core/api/services/notification-stream.service';
import {
  QuickScheduleDialog,
  QuickScheduleDialogData,
} from '../../../appointments/quick-schedule.dialog';
import { TuiButton } from '@taiga-ui/core';
import { currentDateLocale } from '../../../../shared/utils/date';

@Component({
  selector: 'app-patient-next-appointment',
  standalone: true,
  imports: [CommonModule, RouterLink, TranslocoDirective, TuiButton],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './patient-next-appointment.html'
})
export class PatientNextAppointment implements OnInit {
  private readonly appointmentService = inject(AppointmentService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly modal = inject(ModalService);
  private readonly transloco = inject(TranslocoService);
  private readonly notificationStream = inject(NotificationStreamService);
  private readonly destroyRef = inject(DestroyRef);

  loading = signal(false);
  nextAppointment = signal<AppointmentDto | null>(null);

  /** En pausa, de alta o en abandono el backend rechaza el reagendado: no se ofrece. */
  readonly canReschedule = this.tenantCtx.canWriteOwnData;

  ngOnInit() {
    this.loadNextAppointment();
    this.listenToAppointmentChanges();
  }

  /**
   * El nutricionista confirma, mueve o cancela desde su panel y la tarjeta se
   * entera por el canal de avisos, sin recargar. Tras una reconexión se recarga
   * igualmente: en ese hueco pueden haberse perdido avisos.
   */
  private listenToAppointmentChanges() {
    this.notificationStream.notifications$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((notification) => {
        if (notification.data?.type?.startsWith('APPOINTMENT_')) {
          this.loadNextAppointment();
        }
      });

    this.notificationStream.reconnected$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.loadNextAppointment());
  }

  loadNextAppointment() {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    this.loading.set(true);
    this.appointmentService.getByPatient(tenantId, userId).subscribe({
      next: (result) => {
        this.nextAppointment.set(findNextAppointment(result?.content ?? []));
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  /**
   * Reagenda con el mismo agendado rápido del panel del profesional: así el
   * paciente elige entre las horas que de verdad quedan libres en la agenda de
   * su nutricionista en vez de escribir una hora a ciegas. El `PATCH` que se
   * manda es el de siempre, así que su cambio vuelve a quedar como propuesta.
   */
  reschedule(appt: AppointmentDto) {
    this.modal.open<boolean, QuickScheduleDialogData>(QuickScheduleDialog, {
      label: this.transloco.translate('appointments.reschedule_title'),
      size: 'l',
      data: { appointment: appt },
    }).subscribe((result) => {
      if (result) {
        this.loadNextAppointment();
      }
    });
  }

  formatMonth(isoString: string): string {
    const d = new Date(isoString);
    return d.toLocaleDateString(currentDateLocale(), { month: 'short' }).replace('.', '');
  }

  formatDay(isoString: string): string {
    const d = new Date(isoString);
    return d.toLocaleDateString(currentDateLocale(), { day: 'numeric' });
  }

  formatTime(isoString: string): string {
    const d = new Date(isoString);
    return d.toLocaleTimeString(currentDateLocale(), { hour: '2-digit', minute: '2-digit', hour12: false });
  }
}
