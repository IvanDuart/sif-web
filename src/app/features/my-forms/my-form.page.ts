import { Component, OnInit, computed, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiDay } from '@taiga-ui/cdk';
import { TuiButton, TuiCalendar, TuiCheckbox, TuiDropdown, TuiInput, TuiRadio, TuiTextfield } from '@taiga-ui/core';
import { TuiBadge, TuiInputDate, TuiTextarea } from '@taiga-ui/kit';

import { FormService } from '../../core/api/services/form.api';
import {
  FORM_ANSWERS_INVALID_CODE,
  FORM_ASSIGNMENT_NOT_PENDING_CODE,
  FormAnswers,
  FormAnswerValue,
  FormAssignmentDetail,
  FormQuestion,
  formatFormAnswer,
  isFormAnswerMissing,
} from '../../core/api/models/form.model';
import { newIdempotencyKey } from '../../core/api/idempotency';
import { problemDetailCode, problemDetailMessage } from '../../core/http/error.interceptor';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import {
  FormAnswerError,
  answerableQuestions,
  dueState,
  formDay,
  formDraftStore,
  maxLengthOf,
  questionInDetail,
  serializeFormAnswers,
  validateFormAnswers,
} from './form-answers';

/** Error de una pregunta: una clave propia o el texto tal cual del backend. */
interface QuestionError {
  key?: FormAnswerError;
  text?: string;
}

/**
 * Un formulario del paciente (`/my-forms/:assignmentId`), pintado con el
 * esquema **de la versión asignada**. Pendiente: se rellena y se envía una sola
 * vez. Completado: sus respuestas en solo lectura. Cancelado: solo el aviso.
 *
 * Lo escrito se guarda como borrador mientras se rellena (ver
 * `formDraftStore`) y se recupera al volver.
 */
@Component({
  selector: 'app-my-form',
  standalone: true,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    TranslocoDirective,
    TuiBadge,
    TuiButton,
    TuiCalendar,
    TuiCheckbox,
    TuiDropdown,
    TuiInput,
    TuiInputDate,
    TuiRadio,
    TuiTextarea,
    TuiTextfield,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './my-form.page.html',
})
export default class MyFormPage implements OnInit {
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  /** Parámetro de ruta (`withComponentInputBinding`). */
  readonly assignmentId = input.required<string>();

  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  readonly detail = signal<FormAssignmentDetail | null>(null);
  readonly answers = signal<FormAnswers>({});
  readonly errors = signal<Record<string, QuestionError>>({});
  /** `detail` del backend que no se pudo anclar a ninguna pregunta. */
  readonly serverDetail = signal<string | null>(null);
  readonly restoredDraft = signal(false);
  readonly submitting = signal(false);

  readonly today = TuiDay.currentLocal();
  readonly canWrite = this.tenantCtx.canWriteOwnData;

  readonly questions = computed(() => answerableQuestions(this.detail()?.schema));
  readonly isPending = computed(() => this.detail()?.status === 'PENDING');
  /** Se contesta solo si está pendiente y el paciente puede escribir. */
  readonly editable = computed(() => this.isPending() && this.canWrite());
  readonly due = computed(() => {
    const detail = this.detail();
    return detail ? dueState(detail) : 'none';
  });
  readonly dueDate = computed(() => (this.isPending() ? (this.detail()?.dueDate ?? null) : null));
  readonly submittedAt = computed(() => this.detail()?.response?.submittedAt ?? this.detail()?.completedAt ?? null);
  readonly assignedBy = computed(() => {
    const author = this.detail()?.assignedBy;
    return [author?.firstName, author?.lastName].filter(Boolean).join(' ') || null;
  });
  readonly answeredCount = computed(
    () => this.questions().filter((question) => !isFormAnswerMissing(this.answers()[question.id])).length
  );
  /**
   * Valor de los campos de fecha. Se deriva de `answers` para que cada ciclo de
   * detección reciba el mismo objeto y `ngModel` no reescriba el campo.
   */
  readonly dayValues = computed(() => {
    const days: Record<string, TuiDay | null> = {};
    for (const question of this.questions()) {
      if (question.type !== 'DATE') continue;
      days[question.id] = toTuiDay(this.answers()[question.id]);
    }
    return days;
  });

  /** Una clave por intento de envío, reutilizada en sus reintentos. */
  private idempotencyKey: string | null = null;

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.state.set('loading');
    this.formService.getAssignment(tenantId, this.assignmentId()).subscribe({
      next: (detail) => {
        this.hydrate(detail);
        this.state.set('ready');
      },
      error: () => this.state.set('error'),
    });
  }

  /**
   * Prepara las respuestas: las enviadas si ya no está pendiente, o el
   * borrador si lo hay. Una asignación que ya no está pendiente no conserva
   * borrador.
   */
  private hydrate(detail: FormAssignmentDetail): void {
    let answers: FormAnswers = {};
    let restored = false;
    if (detail.status !== 'PENDING') {
      formDraftStore.clear(detail.id);
      answers = { ...(detail.response?.answers ?? {}) };
    } else {
      const draft = formDraftStore.load(detail.id);
      if (draft) {
        // Tal y como lo escribió («72,5»), pero solo las preguntas de esta versión.
        for (const question of answerableQuestions(detail.schema)) {
          const value = draft[question.id];
          if (!isFormAnswerMissing(value)) answers[question.id] = value!;
        }
        restored = Object.keys(answers).length > 0;
      }
    }
    this.detail.set(detail);
    this.answers.set(answers);
    this.errors.set({});
    this.serverDetail.set(null);
    this.restoredDraft.set(restored);
    this.idempotencyKey = null;
  }

  value(question: FormQuestion): FormAnswerValue | undefined {
    return this.answers()[question.id];
  }

  setAnswer(question: FormQuestion, value: FormAnswerValue): void {
    if (!this.editable()) return;
    this.answers.update((answers) => ({ ...answers, [question.id]: value }));
    this.errors.update((errors) => {
      if (!errors[question.id]) return errors;
      const next = { ...errors };
      delete next[question.id];
      return next;
    });
    this.restoredDraft.set(false);
    // Lo que se cambie es un intento nuevo: no debe reutilizar la clave anterior.
    this.idempotencyKey = null;
    const detail = this.detail();
    if (detail) formDraftStore.save(detail.id, this.answers());
  }

  setDay(question: FormQuestion, day: TuiDay | null): void {
    this.setAnswer(question, day ? formDay(day.toLocalNativeDate()) : null);
  }

  isChecked(question: FormQuestion, option: string): boolean {
    const value = this.value(question);
    return Array.isArray(value) && value.includes(option);
  }

  toggleOption(question: FormQuestion, option: string, checked: boolean): void {
    const current = this.value(question);
    const selected = Array.isArray(current) ? current.filter((item) => item !== option) : [];
    if (checked) selected.push(option);
    // Se conserva el orden del esquema, no el del clic.
    const ordered = (question.options ?? []).filter((item) => selected.includes(item));
    this.setAnswer(question, ordered);
  }

  scaleValues(question: FormQuestion): number[] {
    const { min, max } = question;
    if (typeof min !== 'number' || typeof max !== 'number' || !Number.isInteger(min) || !Number.isInteger(max)) return [];
    if (min >= max || max - min > 20) return [];
    return Array.from({ length: max - min + 1 }, (_, index) => min + index);
  }

  maxLength(question: FormQuestion): number {
    return maxLengthOf(question);
  }

  textValue(question: FormQuestion): string {
    const value = this.value(question);
    return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  }

  hasRange(question: FormQuestion): boolean {
    return typeof question.min === 'number' || typeof question.max === 'number';
  }

  maxDay(question: FormQuestion): TuiDay | null {
    return question.noFutureDates ? this.today : null;
  }

  errorOf(question: FormQuestion): QuestionError | null {
    return this.errors()[question.id] ?? null;
  }

  /** Respuesta enviada, legible. `null` si no se contestó. */
  answerText(question: FormQuestion): string | null {
    const value = this.value(question);
    if (isFormAnswerMissing(value)) return null;
    if (typeof value === 'boolean') return this.transloco.translate(value ? 'common.yes' : 'common.no');
    if (question.type === 'DATE' && typeof value === 'string') {
      const day = toTuiDay(value);
      return day ? day.toLocalNativeDate().toLocaleDateString(this.transloco.getActiveLang(), { dateStyle: 'medium' }) : value;
    }
    return formatFormAnswer(question, value);
  }

  submit(): void {
    const detail = this.detail();
    const tenantId = this.tenantCtx.currentTenantId();
    if (!detail || !tenantId || !this.editable() || this.submitting()) return;

    const answers = serializeFormAnswers(detail.schema, this.answers());
    const errors = validateFormAnswers(detail.schema, answers);
    if (Object.keys(errors).length > 0) {
      this.errors.set(Object.fromEntries(Object.entries(errors).map(([id, key]) => [id, { key }])));
      this.serverDetail.set(null);
      this.notify.warning(this.transloco.translate('my_forms.validation_error'));
      this.focusQuestion(Object.keys(errors)[0], detail);
      return;
    }

    this.idempotencyKey ??= newIdempotencyKey();
    this.submitting.set(true);
    this.errors.set({});
    this.serverDetail.set(null);

    this.formService.submitResponse(tenantId, detail.id, answers, this.idempotencyKey).subscribe({
      next: (submitted) => {
        this.submitting.set(false);
        formDraftStore.clear(detail.id);
        this.hydrate(submitted?.status ? submitted : { ...detail, status: 'COMPLETED' });
        this.notify.success(this.transloco.translate('my_forms.submitted'));
        // Si el backend no devolvió el detalle completo, se pide de nuevo.
        if (!submitted?.status) this.load();
      },
      error: (error: HttpErrorResponse) => this.onSubmitError(error, detail),
    });
  }

  private onSubmitError(error: HttpErrorResponse, detail: FormAssignmentDetail): void {
    this.submitting.set(false);
    const code = problemDetailCode(error);

    // Ya se respondió o se canceló (otra pestaña, la app): se enseña el estado real.
    if (code === FORM_ASSIGNMENT_NOT_PENDING_CODE || error.status === 409) {
      formDraftStore.clear(detail.id);
      this.notify.warning(this.transloco.translate('my_forms.no_longer_pending'));
      this.load();
      return;
    }

    if (code === FORM_ANSWERS_INVALID_CODE || (error.status === 400 && code?.startsWith('error.form_answers'))) {
      const message = problemDetailMessage(error);
      const questionId = questionInDetail(detail.schema, message);
      if (questionId && message) {
        this.errors.set({ [questionId]: { text: message } });
        this.focusQuestion(questionId, detail);
      } else {
        this.serverDetail.set(message ?? this.transloco.translate('my_forms.validation_error'));
      }
      this.notify.warning(this.transloco.translate('my_forms.validation_error'));
      return;
    }

    // Un fallo de red puede haber llegado al servidor: se conserva la clave
    // para que el reintento devuelva la respuesta original.
    this.notify.error(
      this.transloco.translate(error.status === 403 ? 'my_forms.forbidden' : 'my_forms.submit_error')
    );
  }

  /** Lleva el foco a la primera pregunta con error, como haría un formulario nativo. */
  private focusQuestion(questionId: string, detail: FormAssignmentDetail): void {
    if (!answerableQuestions(detail.schema).some((question) => question.id === questionId)) return;
    setTimeout(() => {
      const card = document.getElementById(`question-${questionId}`);
      card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card?.querySelector<HTMLElement>('input, textarea, button')?.focus({ preventScroll: true });
    });
  }
}

function toTuiDay(value: FormAnswerValue | undefined): TuiDay | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return TuiDay.fromLocalNativeDate(new Date(year, month - 1, day));
}
