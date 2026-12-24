import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiButton, TuiCalendar, TuiDialogContext, TuiDropdown, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiButtonLoading, TuiInputDate, TuiInputTime } from '@taiga-ui/kit';
import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import { TranslocoDirective } from '@jsverse/transloco';

import { BodyMeasurementService } from '../../core/api/services/body-measurement.api';
import { MeasurementPoint } from '../../core/api/models/body-measurement.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import {
  OPTIONAL_SELF_FIELDS,
  SELF_MEASUREMENT_FIELDS,
  SelfMeasurementField,
  SelfMeasurementValues,
  buildSelfMeasurementRequest,
  isNotEditableByPatient,
} from './self-measurement';

export interface SelfMeasurementDialogData {
  /** Toma propia pendiente que se corrige. Sin ella, alta nueva. */
  measurement?: MeasurementPoint | null;
}

/** Resultado al cerrar: `saved`, o `stale` si la toma ya no era editable (hay que recargar). */
export type SelfMeasurementDialogResult = 'saved' | 'stale';

/**
 * Alta o corrección de una medición del propio paciente, como la hoja de la
 * app: peso obligatorio, fecha y hora (nunca futuras) y «Más medidas» plegadas.
 */
@Component({
  selector: 'app-self-measurement-dialog',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    TuiButton,
    TuiButtonLoading,
    TuiInput,
    TuiLabel,
    TuiTextfield,
    TuiInputDate,
    TuiInputTime,
    TuiCalendar,
    TuiDropdown,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './self-measurement.dialog.html',
})
export class SelfMeasurementDialog {
  private readonly measurementService = inject(BodyMeasurementService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  readonly context = injectContext<TuiDialogContext<SelfMeasurementDialogResult, SelfMeasurementDialogData>>();

  private readonly existing = this.context.data?.measurement ?? null;
  readonly isEdit = !!this.existing?.id;
  readonly fields = SELF_MEASUREMENT_FIELDS;
  readonly today = TuiDay.currentLocal();

  readonly saving = signal(false);
  readonly errorKey = signal<string | null>(null);
  readonly showMore = signal(OPTIONAL_SELF_FIELDS.some((field) => this.existing?.[field] != null));

  readonly form = new FormGroup({
    ...(Object.fromEntries(
      SELF_MEASUREMENT_FIELDS.map((def) => [
        def.field,
        new FormControl<number | null>(this.existing?.[def.field] ?? null, [
          ...(def.field === 'weightKg' ? [Validators.required] : []),
          Validators.min(def.min),
          Validators.max(def.max),
        ]),
      ])
    ) as Record<SelfMeasurementField, FormControl<number | null>>),
    measuredDate: new FormControl<TuiDay | null>(null, Validators.required),
    measuredTime: new FormControl<TuiTime | null>(null, Validators.required),
  });

  constructor() {
    const at = this.existing?.measuredAt ? new Date(this.existing.measuredAt) : new Date();
    this.form.controls.measuredDate.setValue(TuiDay.fromLocalNativeDate(at));
    this.form.controls.measuredTime.setValue(new TuiTime(at.getHours(), at.getMinutes()));
  }

  invalid(field: SelfMeasurementField): boolean {
    const control = this.form.controls[field];
    return control.invalid && (control.touched || control.dirty);
  }

  cancel(): void {
    this.context.$implicit.complete();
  }

  save(): void {
    this.form.markAllAsTouched();
    if (this.form.invalid) {
      // Un valor fuera de rango puede estar en «Más medidas» plegadas.
      if (OPTIONAL_SELF_FIELDS.some((field) => this.form.controls[field].invalid)) this.showMore.set(true);
      return;
    }

    const raw = this.form.getRawValue();
    const day = raw.measuredDate as TuiDay;
    const time = raw.measuredTime as TuiTime;
    const measuredAt = new Date(day.year, day.month, day.day, time.hours, time.minutes);
    if (measuredAt.getTime() > Date.now()) {
      this.errorKey.set('evolution.self_date_in_future');
      return;
    }

    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    const values = Object.fromEntries(
      SELF_MEASUREMENT_FIELDS.map((def) => [def.field, raw[def.field] ?? null])
    ) as SelfMeasurementValues;
    const request = buildSelfMeasurementRequest(values, measuredAt, this.existing);

    this.saving.set(true);
    this.errorKey.set(null);
    const save$ =
      this.isEdit && this.existing?.id
        ? this.measurementService.updateSelf(tenantId, userId, this.existing.id, request)
        : this.measurementService.createSelf(tenantId, userId, request);

    save$.subscribe({
      next: () => {
        this.saving.set(false);
        this.context.completeWith('saved');
      },
      error: (error: unknown) => {
        this.saving.set(false);
        if (isNotEditableByPatient(error)) {
          this.errorKey.set('evolution.self_not_editable');
          return;
        }
        this.errorKey.set('evolution.self_save_error');
      },
    });
  }

  /** Tras «ya no es editable» el botón cierra y la página recarga la lista. */
  closeStale(): void {
    this.context.completeWith('stale');
  }
}
