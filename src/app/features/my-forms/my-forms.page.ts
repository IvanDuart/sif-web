import { Component, DestroyRef, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';

import { FormService } from '../../core/api/services/form.api';
import { FormAssignmentSummary } from '../../core/api/models/form.model';
import { NotificationStreamService } from '../../core/api/services/notification-stream.service';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import { PageHeader } from '../../shared/ui/page-header';
import { EmptyState } from '../../shared/ui/empty-state';
import { dueState, groupPatientForms } from './form-answers';

/**
 * «Mis formularios» (`/my-forms`), como en la app: pendientes arriba (lo que
 * antes vence primero) y completados debajo, en solo lectura. Los cancelados
 * no se enseñan: no se pueden abrir ni responder.
 */
@Component({
  selector: 'app-my-forms',
  standalone: true,
  imports: [DatePipe, NgTemplateOutlet, RouterLink, TranslocoDirective, TuiBadge, TuiButton, PageHeader, EmptyState],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './my-forms.page.html',
})
export default class MyFormsPage implements OnInit {
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly notificationStream = inject(NotificationStreamService);
  private readonly destroyRef = inject(DestroyRef);

  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  readonly assignments = signal<FormAssignmentSummary[]>([]);
  readonly groups = computed(() => groupPatientForms(this.assignments()));
  readonly isEmpty = computed(() => this.groups().pending.length === 0 && this.groups().completed.length === 0);

  protected readonly dueState = dueState;

  ngOnInit(): void {
    this.load();
    // Un formulario nuevo del centro aparece sin recargar.
    this.notificationStream.notifications$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((notification) => {
      if (notification.data?.type?.startsWith('FORM_')) this.load(false);
    });
    this.notificationStream.reconnected$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.load(false));
  }

  load(showSpinner = true): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;
    if (showSpinner) this.state.set('loading');
    this.formService.listAssignments(tenantId, userId).subscribe({
      next: (list) => {
        this.assignments.set(list ?? []);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }
}
