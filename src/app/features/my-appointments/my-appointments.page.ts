import { Component, DestroyRef, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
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
import { WaitlistService } from '../../core/api/services/waitlist.api';
import { WaitlistEntryDto, WaitlistOfferDto } from '../../core/api/models/waitlist.model';
import { isOfferGone, resolveWaitlistError } from '../../core/api/waitlist-errors';
import { ConfirmService } from '../../core/ui';
import { WaitlistEntryDialog, WaitlistEntryDialogData } from '../../shared/waitlist/waitlist-entry.dialog';
import { summarizeEntry } from '../../shared/waitlist/waitlist-format';
import { currentDateLocale } from '../../shared/utils/date';
import {
  canCancel,
  canReschedule,
  groupAppointments,
  isActiveAppointment,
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
  changeDetection: ChangeDetectionStrategy.Eager,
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
  private readonly waitlist = inject(WaitlistService);
  private readonly confirm = inject(ConfirmService);

  // ── Lista de espera (P10) ─────────────────────────────────────────────
  /** Su entrada en espera, si la tiene (solo puede haber una por centro). */
  readonly waitlistEntry = signal<WaitlistEntryDto | null>(null);
  /** Huecos que le han ofrecido y aún no ha contestado. */
  readonly offers = signal<WaitlistOfferDto[]>([]);
  readonly respondingId = signal<string | null>(null);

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
        const type = notification.data?.type ?? '';
        if (type.startsWith('APPOINTMENT_')) this.load(false);
        if (type.startsWith('WAITLIST_')) this.loadWaitlist();
      });
    this.notificationStream.reconnected$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.load(false);
      this.loadWaitlist();
    });
    this.loadWaitlist();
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

  // ── Lista de espera (P10) ─────────────────────────────────────────────

  loadWaitlist(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.waitlist.list(tenantId).subscribe({
      next: (entries) => this.waitlistEntry.set(entries[0] ?? null),
      error: () => this.waitlistEntry.set(null),
    });
    this.waitlist.myOffers(tenantId).subscribe({
      next: (offers) => this.offers.set(offers),
      error: () => this.offers.set([]),
    });
  }

  /** Apuntarse o cambiar sus preferencias. */
  openWaitlistEntry(): void {
    const appointments = this.appointments();
    const known = knownNutritionistId(appointments);
    const knownName = known ? appointments.find((a) => a.nutritionistId === known)?.nutritionistName : null;
    const entry = this.waitlistEntry();
    this.modal
      .open<WaitlistEntryDto | undefined, WaitlistEntryDialogData>(WaitlistEntryDialog, {
        label: this.transloco.translate(entry ? 'waitlist.edit_mine_title' : 'waitlist.join_title'),
        size: 'm',
        data: {
          entry,
          staff: false,
          activeAppointments: appointments.filter((a) => isActiveAppointment(a)),
          knownNutritionist: known && knownName ? { id: known, name: knownName } : null,
        },
      })
      .subscribe((saved) => {
        if (saved) this.waitlistEntry.set(saved);
      });
  }

  leaveWaitlist(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const entry = this.waitlistEntry();
    if (!tenantId || !entry) return;
    this.confirm
      .confirm({
        label: this.transloco.translate('waitlist.leave'),
        content: this.transloco.translate('waitlist.leave_confirm'),
        yes: this.transloco.translate('waitlist.leave'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.waitlist.remove(tenantId, entry.id).subscribe({
          next: () => {
            this.notify.success(this.transloco.translate('waitlist.left'));
            this.loadWaitlist();
          },
          error: (err) =>
            this.notify.error(resolveWaitlistError(err, 'waitlist.save_error', (key) => this.transloco.translate(key))),
        });
      });
  }

  /** Aceptar un hueco: gana el primero. Si otro fue antes, se avisa y se recarga. */
  acceptOffer(offer: WaitlistOfferDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.respondingId.set(offer.id);
    this.waitlist.accept(tenantId, offer.id).subscribe({
      next: () => {
        this.respondingId.set(null);
        this.notify.success(this.transloco.translate('waitlist.accepted', { date: this.formatOfferSlot(offer) }));
        this.load(false);
        this.loadWaitlist();
      },
      error: (err: HttpErrorResponse) => {
        this.respondingId.set(null);
        this.loadWaitlist();
        this.notify.error(
          isOfferGone(err)
            ? this.transloco.translate('waitlist.error_offer_not_available')
            : resolveWaitlistError(err, 'waitlist.accept_error', (key) => this.transloco.translate(key))
        );
      },
    });
  }

  declineOffer(offer: WaitlistOfferDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.respondingId.set(offer.id);
    this.waitlist.decline(tenantId, offer.id).subscribe({
      next: () => {
        this.respondingId.set(null);
        this.loadWaitlist();
      },
      error: (err) => {
        this.respondingId.set(null);
        this.loadWaitlist();
        this.notify.error(resolveWaitlistError(err, 'waitlist.accept_error', (key) => this.transloco.translate(key)));
      },
    });
  }

  waitlistSummary(entry: WaitlistEntryDto): string {
    return summarizeEntry(entry, (key, params) => this.transloco.translate(key, params), currentDateLocale());
  }

  formatOfferSlot(offer: WaitlistOfferDto): string {
    const start = new Date(offer.startTime);
    const end = new Date(offer.endTime);
    const day = start.toLocaleDateString(currentDateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
    const hour = (d: Date) => d.toLocaleTimeString(currentDateLocale(), { hour: '2-digit', minute: '2-digit' });
    return `${day}, ${hour(start)}–${hour(end)}`;
  }

  formatShortDate(iso: string): string {
    return new Date(iso).toLocaleString(currentDateLocale(), {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }
}
