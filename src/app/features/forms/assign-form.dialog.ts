import { Component, computed, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  TuiButton,
  TuiCalendar,
  TuiDialogContext,
  TuiDropdown,
  TuiError,
  TuiLabel,
  TuiTextfield,
} from '@taiga-ui/core';
import { TuiChevron, TuiDataListWrapper, TuiInputDate, TuiSelect } from '@taiga-ui/kit';
import { TuiDay } from '@taiga-ui/cdk';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';

import { FormService } from '../../core/api/services/form.api';
import { FormAssignmentSummary, FormTemplateSummary } from '../../core/api/models/form.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import { formErrorMessage } from './form-errors';

import { FieldErrorLink } from '../../shared/ui/field-error-link';
export interface AssignFormDialogInput {
  userId: string;
  patientName: string;
}

/**
 * "Enviar formulario" desde la ficha del paciente: plantilla activa + fecha
 * límite opcional. El mensaje de `409 error.form_patient_not_active` se
 * traduce y se muestra en el propio diálogo, no como error genérico.
 */
@Component({
  selector: 'app-assign-form-dialog',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    TuiButton,
    TuiCalendar,
    TuiDropdown,
    TuiError, FieldErrorLink,
    TuiLabel,
    TuiTextfield,
    TuiChevron,
    TuiDataListWrapper,
    TuiInputDate,
    TuiSelect,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './assign-form.dialog.html',
})
export class AssignFormDialog implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly context = injectContext<
    TuiDialogContext<FormAssignmentSummary | null, AssignFormDialogInput>
  >();

  readonly templates = signal<FormTemplateSummary[]>([]);
  readonly loadingTemplates = signal(false);
  readonly saving = signal(false);
  readonly submitError = signal<string | null>(null);

  readonly today = TuiDay.currentLocal();
  readonly templateIds = computed(() => this.templates().map((template) => template.id));
  readonly templateStringify = (id: string): string =>
    this.templates().find((template) => template.id === id)?.name ?? id;

  readonly form = this.fb.group({
    formId: ['', Validators.required],
    dueDate: [null as TuiDay | null],
  });

  ngOnInit(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.loadingTemplates.set(true);
    this.formService.listTemplates(tenantId).subscribe({
      next: (templates) => {
        this.templates.set((templates ?? []).filter((template) => template.active));
        this.loadingTemplates.set(false);
      },
      error: () => {
        this.templates.set([]);
        this.loadingTemplates.set(false);
      },
    });
  }

  cancel(): void {
    this.context.$implicit.complete();
  }

  save(): void {
    if (this.saving()) return;
    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.context.data?.userId;
    if (!tenantId || !userId) return;

    const raw = this.form.getRawValue();
    this.saving.set(true);
    this.submitError.set(null);

    this.formService
      .assign(
        tenantId,
        userId,
        {
          formId: raw.formId!,
          dueDate: toIsoDay(raw.dueDate),
        },
        true
      )
      .subscribe({
        next: (assignment) => {
          this.saving.set(false);
          this.notify.success(this.transloco.translate('forms.assigned'));
          this.context.$implicit.next(assignment);
          this.context.$implicit.complete();
        },
        error: (error) => {
          this.saving.set(false);
          const message = formErrorMessage(error, (key) => this.transloco.translate(key));
          this.submitError.set(message);
          this.notify.error(message);
        },
      });
  }
}

function toIsoDay(day: TuiDay | null): string | null {
  if (!day) return null;
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${day.year}-${pad(day.month + 1)}-${pad(day.day)}`;
}
