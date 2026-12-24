import { Component, DestroyRef, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';

import { FormService } from '../../../../core/api/services/form.api';
import { FormAssignmentSummary } from '../../../../core/api/models/form.model';
import { NotificationStreamService } from '../../../../core/api/services/notification-stream.service';
import { TenantContextService } from '../../../../core/tenant/tenant-context.service';
import { AuthService } from '../../../../core/auth/auth.service';
import { groupPatientForms } from '../../../my-forms/form-answers';

/**
 * Aviso del panel del paciente con los formularios por responder, como la
 * tarjeta de inicio de la app. Sin pendientes (o si la carga falla) no ocupa
 * sitio. Con uno solo lleva directo a él.
 */
@Component({
  selector: 'app-patient-pending-forms',
  standalone: true,
  imports: [RouterLink, TranslocoDirective, TuiButton],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (pending().length > 0) {
      <div
        *transloco="let t"
        class="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-md border border-primary-100 bg-primary-50 px-4 py-3 dark:border-brand-tint-50 dark:bg-brand-tint-20"
        role="status"
      >
        <i class="fa-solid fa-clipboard-list text-lg text-ink-accent" aria-hidden="true"></i>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-semibold text-surface-900 dark:text-surface-0">{{ t('my_forms.pending_card_title') }}</p>
          <p class="mt-0.5 text-[13px] text-surface-600 dark:text-surface-300">
            @if (pending().length === 1) {
              {{ t('my_forms.pending_card_one', { name: pending()[0].formName }) }}
            } @else {
              {{ t('my_forms.pending_card', { count: pending().length }) }}
            }
          </p>
        </div>
        <a tuiButton appearance="primary" size="s" [routerLink]="target()">{{ t('my_forms.pending_card_action') }}</a>
      </div>
    }
  `,
})
export class PatientPendingForms implements OnInit {
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly notificationStream = inject(NotificationStreamService);
  private readonly destroyRef = inject(DestroyRef);

  readonly pending = signal<FormAssignmentSummary[]>([]);
  readonly target = computed(() => {
    const pending = this.pending();
    return pending.length === 1 ? ['/my-forms', pending[0].id] : ['/my-forms'];
  });

  ngOnInit(): void {
    this.load();
    this.notificationStream.notifications$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((notification) => {
      if (notification.data?.type?.startsWith('FORM_')) this.load();
    });
    this.notificationStream.reconnected$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load());
  }

  private load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;
    this.formService.listAssignments(tenantId, userId, 'PENDING', true).subscribe({
      next: (list) => this.pending.set(groupPatientForms(list ?? []).pending),
      error: () => this.pending.set([]),
    });
  }
}
