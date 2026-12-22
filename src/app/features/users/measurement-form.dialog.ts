import { Component, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiDialogContext, TuiButton, TuiInput, TuiTextfield, TuiLabel, TuiCalendar, TuiDropdown } from '@taiga-ui/core';
import { TuiTextarea, TuiInputDate, TuiInputTime } from '@taiga-ui/kit';
import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import { BodyMeasurementService } from '../../core/api/services/body-measurement.api';
import {
  BodyMeasurementDto,
  CreateBodyMeasurementRequest,
  UpdateBodyMeasurementRequest,
  measurementOrigin,
  isPendingReview,
  actorName
} from '../../core/api/models/body-measurement.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { formAccess } from '../assistant/mascot/fill/descriptor';
import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import { MEASUREMENT_SURFACE } from '../assistant/mascot/fill/surfaces/measurement.surface';

/**
 * Campos numéricos de una medición, en el mismo orden que el formulario. Se recorren en lugar de
 * enumerarlos uno a uno al construir el payload: el `PUT` es un reemplazo completo, así que cada
 * campo tiene que viajar aunque esté vacío, y una lista única evita que alguno se quede atrás al
 * añadir métricas nuevas.
 */
const MEASUREMENT_METRIC_FIELDS = [
  'heightCm', 'weightKg', 'bodyFatPct', 'muscleMassPct', 'bodyWaterPct', 'visceralFatLevel', 'boneMassKg',
  'waistCm', 'chestCm', 'hipsCm', 'contourCm', 'armCm', 'wristCircumferenceCm',
  'trunkFatPct', 'trunkMassKg',
  'rightArmFatPct', 'rightArmMassKg', 'leftArmFatPct', 'leftArmMassKg',
  'rightLegFatPct', 'rightLegMassKg', 'leftLegFatPct', 'leftLegMassKg'
] as const;

type MeasurementMetricField = typeof MEASUREMENT_METRIC_FIELDS[number];

/** Etiqueta de cada campo (ya lleva la unidad), para las pistas y el resumen. */
const FIELD_LABEL_KEYS: Record<MeasurementMetricField, string> = {
  heightCm: 'users.height_cm',
  weightKg: 'measurements.weight',
  bodyFatPct: 'measurements.body_fat',
  muscleMassPct: 'measurements.muscle_mass',
  bodyWaterPct: 'measurements.body_water',
  visceralFatLevel: 'measurements.visceral_fat',
  boneMassKg: 'measurements.bone_mass',
  waistCm: 'measurements.waist',
  chestCm: 'measurements.chest',
  hipsCm: 'measurements.hips',
  contourCm: 'measurements.contour',
  armCm: 'measurements.arm',
  wristCircumferenceCm: 'measurements.wrist_circumference',
  trunkFatPct: 'measurements.summary_trunk_fat',
  trunkMassKg: 'measurements.summary_trunk_mass',
  rightArmFatPct: 'measurements.summary_right_arm_fat',
  rightArmMassKg: 'measurements.summary_right_arm_mass',
  leftArmFatPct: 'measurements.summary_left_arm_fat',
  leftArmMassKg: 'measurements.summary_left_arm_mass',
  rightLegFatPct: 'measurements.summary_right_leg_fat',
  rightLegMassKg: 'measurements.summary_right_leg_mass',
  leftLegFatPct: 'measurements.summary_left_leg_fat',
  leftLegMassKg: 'measurements.summary_left_leg_mass',
};

/**
 * ¿Es el cambio respecto a la toma anterior lo bastante grande para pedir una
 * segunda mirada? No bloquea nada: un 1150 en lugar de 115,0 es el error que
 * se busca, no juzgar la evolución del paciente.
 *
 * - Porcentajes: más de 5 puntos.
 * - Grasa visceral (nivel): más de 3 niveles.
 * - Kilos y centímetros: más de un 10 %.
 */
export function isLargeChange(field: MeasurementMetricField, previous: number, current: number): boolean {
  const diff = Math.abs(current - previous);
  if (field.endsWith('Pct')) return diff > 5;
  if (field === 'visceralFatLevel') return diff > 3;
  if (previous === 0) return current !== 0;
  return diff / Math.abs(previous) > 0.1;
}

export interface MeasurementSummaryRow {
  field: MeasurementMetricField;
  labelKey: string;
  value: number;
  previous: number | null;
  diff: number | null;
  large: boolean;
}

export interface MeasurementFormDialogData {
  userId: string;
  /** Medición a editar. Sin ella el diálogo da de alta una nueva. */
  measurement?: BodyMeasurementDto | null;
  /**
   * Altura del perfil del paciente. Es un dato estable: si ya existe, el formulario no la pide y
   * el alta la toma de aquí. Sólo se pregunta cuando el perfil no la tiene.
   */
  profileHeightCm?: number | null;
  /**
   * Toma inmediatamente anterior (la última al dar de alta; la previa a la que
   * se edita al corregir). Sirve de referencia al teclear y para avisar de
   * cambios inverosímiles.
   */
  previous?: BodyMeasurementDto | null;
}

@Component({
  selector: 'app-measurement-form',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    TranslocoDirective,
    TuiButton,
    TuiInput,
    TuiTextfield,
    TuiLabel,
    TuiTextarea,
    TuiInputDate,
    TuiInputTime,
    TuiCalendar,
    TuiDropdown,
  ],
  templateUrl: './measurement-form.dialog.html'
})
export class MeasurementFormDialog {
  private readonly fb = inject(FormBuilder);
  private readonly measurementService = inject(BodyMeasurementService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly transloco = inject(TranslocoService);
  readonly context = injectContext<TuiDialogContext<boolean, MeasurementFormDialogData>>();
  ref = { close: () => this.context.$implicit.complete() };

  saving = signal(false);
  userId = this.context.data.userId;
  activeStep = signal(1);

  private readonly measurement = this.context.data.measurement ?? null;
  readonly isEdit = this.measurement !== null;

  /** Toma introducida por el paciente: se avisa del origen al corregirla. */
  readonly isPatientMeasurement = this.measurement
    ? measurementOrigin(this.measurement) === 'PATIENT'
    : false;
  readonly isPending = this.measurement ? isPendingReview(this.measurement) : false;
  readonly correctedByName = actorName(this.measurement?.modifiedBy);

  private readonly profileHeightCm = this.context.data.profileHeightCm ?? null;
  /** La altura sólo se pide si el perfil del paciente no la tiene. */
  readonly askHeight = this.profileHeightCm == null;

  readonly previous = this.context.data.previous ?? null;

  form = this.fb.group({
    heightCm: [null as number | null, [Validators.min(30), Validators.max(275)]],
    weightKg: [null as number | null],
    bodyFatPct: [null as number | null],
    muscleMassPct: [null as number | null],
    bodyWaterPct: [null as number | null],
    visceralFatLevel: [null as number | null, [Validators.min(1), Validators.max(59)]],
    boneMassKg: [null as number | null],
    waistCm: [null as number | null],
    chestCm: [null as number | null],
    hipsCm: [null as number | null],
    contourCm: [null as number | null],
    armCm: [null as number | null],
    wristCircumferenceCm: [null as number | null],
    trunkFatPct: [null as number | null],
    trunkMassKg: [null as number | null],
    rightArmFatPct: [null as number | null],
    rightArmMassKg: [null as number | null],
    leftArmFatPct: [null as number | null],
    leftArmMassKg: [null as number | null],
    rightLegFatPct: [null as number | null],
    rightLegMassKg: [null as number | null],
    leftLegFatPct: [null as number | null],
    leftLegMassKg: [null as number | null],
    measuredDate: [TuiDay.fromLocalNativeDate(new Date())],
    measuredTime: [new TuiTime(new Date().getHours(), new Date().getMinutes())],
    notes: ['']
  });

  private readonly formValue = toSignal(this.form.valueChanges, { initialValue: this.form.value });

  /** Lo que se va a guardar, campo a campo, frente a la toma anterior. */
  readonly summary = computed<MeasurementSummaryRow[]>(() => {
    const raw = this.formValue();
    const rows: MeasurementSummaryRow[] = [];
    for (const field of MEASUREMENT_METRIC_FIELDS) {
      if (field === 'heightCm' && !this.askHeight) continue;
      const value = raw[field];
      if (value == null || Number.isNaN(Number(value))) continue;
      const current = Number(value);
      const previous = this.previousValue(field);
      rows.push({
        field,
        labelKey: FIELD_LABEL_KEYS[field],
        value: current,
        previous,
        diff: previous == null ? null : current - previous,
        large: previous != null && isLargeChange(field, previous, current),
      });
    }
    return rows;
  });

  readonly largeChanges = computed(() => this.summary().filter(r => r.large));

  /**
   * Campos fuera de rango (los `min`/`max` del campo). Con alguno, «Registrar»
   * queda desactivado: el resumen dice cuál es para que no parezca un fallo.
   */
  readonly invalidFieldLabels = computed<string[]>(() => {
    this.formValue();
    return MEASUREMENT_METRIC_FIELDS
      .filter(field => this.form.controls[field].invalid)
      .map(field => this.transloco.translate(FIELD_LABEL_KEYS[field]));
  });

  constructor() {
    if (this.measurement) {
      this.patchFromMeasurement(this.measurement);
    }
    // Mientras el diálogo esté abierto, la mascota puede rellenarlo.
    inject(MascotFillService).register(MEASUREMENT_SURFACE, formAccess(this.form));
  }

  private patchFromMeasurement(m: BodyMeasurementDto) {
    for (const field of MEASUREMENT_METRIC_FIELDS) {
      this.form.controls[field].setValue(m[field] ?? null);
    }

    if (m.measuredAt) {
      const measuredAt = new Date(m.measuredAt);
      if (!Number.isNaN(measuredAt.getTime())) {
        this.form.controls.measuredDate.setValue(TuiDay.fromLocalNativeDate(measuredAt));
        this.form.controls.measuredTime.setValue(
          new TuiTime(measuredAt.getHours(), measuredAt.getMinutes())
        );
      }
    }

    this.form.controls.notes.setValue(m.notes ?? '');
  }

  previousValue(field: MeasurementMetricField): number | null {
    const v = this.previous?.[field];
    return v == null ? null : Number(v);
  }

  /** Pista bajo el campo: «Anterior: 115 · 7 nov 2026». */
  previousHint(field: MeasurementMetricField): string | null {
    const v = this.previousValue(field);
    if (v == null) return null;
    return this.transloco.translate('measurements.previous_hint', {
      value: this.formatNumber(v),
      date: this.previousDate,
    });
  }

  /** Aviso de cambio grande para el campo, o null si no aplica. */
  largeChangeHint(field: MeasurementMetricField): string | null {
    const prev = this.previousValue(field);
    const raw = this.formValue()[field];
    if (prev == null || raw == null || Number.isNaN(Number(raw))) return null;
    const current = Number(raw);
    if (!isLargeChange(field, prev, current)) return null;
    return this.transloco.translate('measurements.large_change_hint', { diff: this.formatDiff(current - prev) });
  }

  formatNumber(value: number): string {
    return value.toLocaleString(this.transloco.getActiveLang() === 'en' ? 'en-GB' : 'es-ES', { maximumFractionDigits: 2 });
  }

  formatDiff(value: number): string {
    const sign = value > 0 ? '+' : value < 0 ? '−' : '±';
    return `${sign}${this.formatNumber(Math.abs(value))}`;
  }

  private get previousDate(): string {
    const at = this.previous?.measuredAt;
    if (!at) return '';
    const d = new Date(at);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(this.transloco.getActiveLang() === 'en' ? 'en-GB' : 'es-ES', {
      day: 'numeric', month: 'short', year: 'numeric',
    });
  }

  nextStep() {
    this.activeStep.set(this.activeStep() + 1);
  }

  prevStep() {
    this.activeStep.set(this.activeStep() - 1);
  }

  submit() {
    if (this.form.invalid) return;

    const raw = this.form.value;
    // Con la altura oculta, su valor (el congelado de la toma que se edita) no cuenta como dato
    // introducido: sin otra métrica no hay nada que guardar.
    const hasMetric = MEASUREMENT_METRIC_FIELDS
      .filter(field => this.askHeight || field !== 'heightCm')
      .some(field => raw[field] != null);
    if (!hasMetric) return;

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    // En edición el backend reemplaza la fila entera, así que todos los campos viajan: los que el
    // usuario ha vaciado llegan como null y así se borran, que es como se corrige una toma errónea.
    const request: CreateBodyMeasurementRequest = {};
    for (const field of MEASUREMENT_METRIC_FIELDS) {
      request[field as MeasurementMetricField] = raw[field] ?? null;
    }
    // Alta sin el campo de altura: se envía la del perfil. En edición se conserva la altura
    // congelada de la toma, que ya está en el formulario aunque el campo no se vea.
    if (!this.askHeight && !this.measurement) {
      request.heightCm = this.profileHeightCm;
    }

    if (raw.measuredDate && raw.measuredTime) {
      const d = raw.measuredDate as TuiDay;
      const t = raw.measuredTime as TuiTime;
      const localDate = new Date(d.year, d.month, d.day, t.hours, t.minutes);
      request.measuredAt = keepOriginalInstant(this.measurement?.measuredAt, localDate) ?? localDate.toISOString();
    }
    request.notes = raw.notes || null;

    this.saving.set(true);

    const save$ = this.measurement
      ? this.measurementService.update(tenantId, this.userId, this.measurement.id, request as UpdateBodyMeasurementRequest)
      : this.measurementService.create(tenantId, this.userId, request);

    save$.subscribe({
      next: () => {
        this.saving.set(false);
        this.context.$implicit.next(true);
        this.context.$implicit.complete();
      },
      error: () => this.saving.set(false)
    });
  }
}

/**
 * El selector solo tiene minutos. Si al editar no se ha tocado ni la fecha ni la hora, se
 * devuelve el instante original: reconstruirlo desde el selector borraba los segundos y podía
 * cambiar el orden de dos mediciones del mismo minuto.
 */
export function keepOriginalInstant(original: string | null | undefined, picked: Date): string | null {
  if (!original) return null;
  const date = new Date(original);
  if (Number.isNaN(date.getTime())) return null;
  const sameMinute =
    date.getFullYear() === picked.getFullYear() &&
    date.getMonth() === picked.getMonth() &&
    date.getDate() === picked.getDate() &&
    date.getHours() === picked.getHours() &&
    date.getMinutes() === picked.getMinutes();
  return sameMinute ? original : null;
}
