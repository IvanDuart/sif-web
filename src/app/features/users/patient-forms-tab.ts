import { Component, computed, effect, inject, input, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';

import { FormService } from '../../core/api/services/form.api';
import {
  FormAssignmentStatus,
  FormAssignmentSummary,
} from '../../core/api/models/form.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { ConfirmService, ModalService, NotificationService } from '../../core/ui';
import { EmptyState } from '../../shared/ui/empty-state';
import { formatInstant, formatLocalDate } from '../../shared/utils/date';
import { AssignFormDialog, AssignFormDialogInput } from '../forms/assign-form.dialog';
import { FormResponseDialog, FormResponseDialogInput } from '../forms/form-response.dialog';
import { formErrorMessage } from '../forms/form-errors';

type BadgeAppearance = 'positive' | 'warning' | 'neutral';

/**
 * Ficha del paciente → Formularios (Fase 1C · C2).
 *
 * Pendientes, completados y cancelados. Envía plantillas activas con fecha
 * límite opcional, cancela pendientes y abre las respuestas con el esquema de
 * la versión asignada. La notificación `FORM_COMPLETED` aterriza aquí con
 * `focusAssignmentId`.
 */
@Component({
  selector: 'app-patient-forms-tab',
  standalone: true,
  imports: [TranslocoDirective, TuiButton, TuiBadge, EmptyState],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './patient-forms-tab.html',
})
export class PatientFormsTab implements OnInit {
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly permissions = inject(PermissionsService);
  private readonly modal = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  userId = input.required<string>();
  patientName = input<string>('');
  /** Asignación que debe abrirse al entrar (notificación de formulario completado). */
  focusAssignmentId = input<string | null>(null);

  readonly assignments = signal<FormAssignmentSummary[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly cancelingId = signal<string | null>(null);

  readonly canManage = computed(() => this.permissions.has('MANAGE_FORMS'));

  readonly pending = computed(() => this.byStatus('PENDING'));
  readonly completed = computed(() => this.byStatus('COMPLETED'));
  readonly cancelled = computed(() => this.byStatus('CANCELLED'));

  /** Secciones visibles, en el orden pedido: pendientes → completados → cancelados. */
  readonly groups = computed(() =>
    [
      { status: 'PENDING' as const, labelKey: 'forms.section_pending', items: this.pending() },
      { status: 'COMPLETED' as const, labelKey: 'forms.section_completed', items: this.completed() },
      { status: 'CANCELLED' as const, labelKey: 'forms.section_cancelled', items: this.cancelled() },
    ].filter((group) => group.items.length > 0)
  );

  readonly formatInstant = formatInstant;
  readonly formatLocalDate = formatLocalDate;

  private openedAssignmentId: string | null = null;

  constructor() {
    effect(() => {
      const assignmentId = this.focusAssignmentId();
      if (!assignmentId || assignmentId === this.openedAssignmentId) return;
      this.openedAssignmentId = assignmentId;
      this.openAssignment(assignmentId);
    });
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.userId();
    if (!tenantId || !userId) {
      this.loading.set(false);
      return;
    }

    this.loading.set(true);
    this.loadError.set(false);
    this.formService.listAssignments(tenantId, userId).subscribe({
      next: (assignments) => {
        // El backend ya entrega lo más reciente primero; se mantiene el orden.
        this.assignments.set(assignments ?? []);
        this.loading.set(false);
      },
      error: () => {
        this.assignments.set([]);
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  private byStatus(status: FormAssignmentStatus): FormAssignmentSummary[] {
    return this.assignments().filter((assignment) => assignment.status === status);
  }

  send(): void {
    const userId = this.userId();
    if (!userId) return;

    this.modal
      .open<FormAssignmentSummary | null, AssignFormDialogInput>(AssignFormDialog, {
        label: this.transloco.translate('forms.send'),
        size: 'm',
        data: { userId, patientName: this.patientName() },
      })
      .subscribe((assignment) => {
        if (assignment) this.load();
      });
  }

  open(assignment: FormAssignmentSummary): void {
    this.openAssignment(assignment.id);
  }

  private openAssignment(assignmentId: string): void {
    this.modal
      .open<void, FormResponseDialogInput>(FormResponseDialog, {
        label: this.transloco.translate('forms.detail_title'),
        size: 'l',
        data: { assignmentId },
      })
      .subscribe(() => this.load());
  }

  cancel(assignment: FormAssignmentSummary): void {
    if (this.cancelingId()) return;

    this.confirm
      .confirm({
        label: this.transloco.translate('common.attention'),
        content: this.transloco.translate('forms.cancel_confirm', { name: assignment.formName }),
        yes: this.transloco.translate('forms.cancel_assignment'),
        no: this.transloco.translate('common.no'),
        size: 's',
      })
      .subscribe((confirmed) => {
        if (!confirmed) return;

        const tenantId = this.tenantCtx.currentTenantId();
        if (!tenantId) return;

        this.cancelingId.set(assignment.id);
        this.formService.cancelAssignment(tenantId, assignment.id, true).subscribe({
          next: () => {
            this.cancelingId.set(null);
            this.notify.success(this.transloco.translate('forms.cancelled'));
            this.load();
          },
          error: (error) => {
            this.cancelingId.set(null);
            this.notify.error(
              formErrorMessage(error, (key) => this.transloco.translate(key))
            );
            // Ante `409` la lista ya no está al día: se recarga.
            this.load();
          },
        });
      });
  }

  statusAppearance(status: FormAssignmentStatus): BadgeAppearance {
    switch (status) {
      case 'COMPLETED':
        return 'positive';
      case 'CANCELLED':
        return 'warning';
      default:
        return 'neutral';
    }
  }

  statusLabel(status: FormAssignmentStatus): string {
    return this.transloco.translate(`forms.status_${status.toLowerCase()}`);
  }

  assignedBy(assignment: FormAssignmentSummary): string {
    const author = assignment.assignedBy;
    if (!author) return '—';
    return [author.firstName, author.lastName].filter(Boolean).join(' ') || '—';
  }
}
