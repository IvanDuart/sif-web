import { Component, computed, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { TuiButton, TuiDialogContext } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';

import { FormService } from '../../core/api/services/form.api';
import {
  FormAnswerValue,
  FormAssignmentDetail,
  FormAssignmentStatus,
  FormQuestion,
  formatFormAnswer,
  isFormAnswerMissing,
} from '../../core/api/models/form.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { formatInstantWithTime, formatLocalDate } from '../../shared/utils/date';

export interface FormResponseDialogInput {
  assignmentId: string;
}

type BadgeAppearance = 'positive' | 'warning' | 'neutral';

/**
 * Respuestas de una asignación, renderizadas con **el esquema de su versión**.
 * Cada pregunta se pinta con su respuesta; las no contestadas se marcan.
 */
@Component({
  selector: 'app-form-response-dialog',
  standalone: true,
  imports: [TranslocoDirective, TuiButton, TuiBadge],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './form-response.dialog.html',
})
export class FormResponseDialog implements OnInit {
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly transloco = inject(TranslocoService);

  readonly context = injectContext<TuiDialogContext<void, FormResponseDialogInput>>();

  readonly detail = signal<FormAssignmentDetail | null>(null);
  readonly loading = signal(true);
  readonly loadError = signal(false);

  readonly formatInstant = formatInstantWithTime;
  readonly formatLocalDate = formatLocalDate;
  readonly responses = computed(() => this.detail()?.response?.answers ?? {});
  readonly questions = computed(() => this.detail()?.schema?.questions ?? []);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const assignmentId = this.context.data?.assignmentId;
    if (!tenantId || !assignmentId) {
      this.loading.set(false);
      return;
    }

    this.loading.set(true);
    this.loadError.set(false);
    this.formService.getAssignment(tenantId, assignmentId).subscribe({
      next: (detail) => {
        this.detail.set(detail);
        this.loading.set(false);
      },
      error: () => {
        this.detail.set(null);
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  close(): void {
    this.context.$implicit.complete();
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

  assignedBy(detail: FormAssignmentDetail): string {
    const author = detail.assignedBy;
    if (!author) return '—';
    return [author.firstName, author.lastName].filter(Boolean).join(' ') || '—';
  }

  value(question: FormQuestion): FormAnswerValue | undefined {
    return this.responses()[question.id];
  }

  missing(question: FormQuestion): boolean {
    return isFormAnswerMissing(this.value(question));
  }

  /** Texto de la respuesta; los booleanos y las fechas se resuelven aparte. */
  answer(question: FormQuestion): string | null {
    const value = this.value(question);
    if (question.type === 'DATE' && typeof value === 'string') return formatDay(value);
    return formatFormAnswer(question, value);
  }

  booleanAnswer(question: FormQuestion): boolean | null {
    const value = this.value(question);
    return typeof value === 'boolean' ? value : null;
  }

  /** Respuestas contestadas / total de preguntas de la versión. */
  answeredCount(): number {
    return this.questions().filter((question) => !this.missing(question)).length;
  }
}

/** `yyyy-MM-dd` → `dd/mm/yyyy` sin pasar por `Date` (evita el salto de zona). */
function formatDay(value: string): string {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}
