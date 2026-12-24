import { Component, computed, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiBadge, TuiChevron, TuiDataListWrapper, TuiSelect, TuiSwitch, TuiTextarea } from '@taiga-ui/kit';

import { FormService } from '../../core/api/services/form.api';
import {
  FORM_MAX_QUESTION_LABEL_LENGTH,
  FORM_MAX_QUESTIONS,
  FORM_MAX_SCALE_SPAN,
  FORM_QUESTION_TYPES,
  FORM_SCHEMA_INVALID_CODE,
  FormQuestion,
  FormQuestionIssue,
  FormQuestionType,
  FormSchema,
  FormTemplateDetail,
  FormTemplateRequest,
  isChoiceType,
  issuesByQuestion,
  newQuestion,
  uniqueQuestionId,
  validateFormSchema,
} from '../../core/api/models/form.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import { problemDetailCode, problemDetailMessage } from '../../core/http/error.interceptor';
import { EmptyState } from '../../shared/ui/empty-state';
import { FormPreview } from './form-preview';

/**
 * Constructor de formularios (Fase 1C · C2).
 *
 * El `id` de cada pregunta se genera automáticamente desde su `label` (slug
 * único) y nunca se le pide al usuario. La validación replica la del backend;
 * si el `400` señala una pregunta concreta, el mensaje se pinta en ella.
 */
@Component({
  selector: 'app-form-builder',
  standalone: true,
  imports: [
    FormsModule,
    RouterModule,
    TranslocoDirective,
    TuiButton,
    TuiInput,
    TuiLabel,
    TuiTextfield,
    TuiBadge,
    TuiChevron,
    TuiDataListWrapper,
    TuiSelect,
    TuiSwitch,
    TuiTextarea,
    EmptyState,
    FormPreview,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './form-builder.page.html',
})
export default class FormBuilderPage implements OnInit {
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly name = signal('');
  readonly description = signal('');
  readonly questions = signal<FormQuestion[]>([]);

  /**
   * Ids de las preguntas que ya están guardadas en la plantilla. Ese `id` es la clave de las
   * respuestas: si cambiara al editar el enunciado, las respuestas de versiones distintas
   * dejarían de poder compararse. Solo las preguntas nuevas toman el slug del enunciado.
   */
  private savedIds = new Set<string>();
  readonly version = signal<number | null>(null);
  readonly active = signal(true);

  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly loadError = signal(false);
  readonly showPreview = signal(false);

  /** Formulario enviado una vez: a partir de ahí se muestran las incidencias. */
  readonly submitted = signal(false);
  /** `detail` del `400` por pregunta (backend). */
  readonly serverErrors = signal<Record<string, string>>({});
  /** Error de esquema que no se puede atribuir a una pregunta concreta. */
  readonly formError = signal<string | null>(null);

  readonly isNew = signal(true);
  private formId: string | null = null;
  /** Plantilla de la que se cargan las preguntas (edición o duplicado). */
  private sourceTemplateId: string | null = null;

  readonly typeValues = [...FORM_QUESTION_TYPES];
  readonly maxLabelLength = FORM_MAX_QUESTION_LABEL_LENGTH;
  readonly maxScaleSpan = FORM_MAX_SCALE_SPAN;

  /** Tipo elegido en el selector de "añadir pregunta". */
  newQuestionType: FormQuestionType = 'SHORT_TEXT';

  readonly typeStringify = (value: string): string =>
    this.transloco.translate(`forms.type_${String(value).toLowerCase()}`);

  readonly schema = computed<FormSchema>(() => ({ questions: this.questions() }));
  readonly issues = computed<FormQuestionIssue[]>(() => validateFormSchema(this.schema()));
  readonly issuesMap = computed(() => issuesByQuestion(this.issues()));
  readonly hasErrors = computed(() => this.issues().length > 0);

  readonly pageTitle = computed(() =>
    this.isNew() ? 'forms.builder_create_title' : 'forms.builder_edit_title'
  );

  ngOnInit(): void {
    const id = this.route.snapshot.paramMap.get('id');
    const from = this.route.snapshot.queryParamMap.get('from');

    if (id && id !== 'new') {
      this.isNew.set(false);
      this.formId = id;
      this.loadTemplate(id);
      return;
    }

    if (from) {
      this.loadTemplate(from, true);
      return;
    }

    // Alta desde cero: una pregunta en blanco para no arrancar con un lienzo vacío.
    this.addQuestion('SHORT_TEXT');
  }

  /* ─────────────────────────── Carga ─────────────────────────── */

  private loadTemplate(formId: string, duplicate = false): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.sourceTemplateId = formId;
    this.loading.set(true);
    this.loadError.set(false);
    this.formService.getTemplate(tenantId, formId).subscribe({
      next: (template) => {
        this.loading.set(false);
        if (duplicate) {
          this.applyDuplicate(template);
        } else {
          this.applyTemplate(template);
        }
      },
      error: () => {
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  private applyTemplate(template: FormTemplateDetail): void {
    this.name.set(template.name ?? '');
    this.description.set(template.description ?? '');
    this.version.set(template.version ?? null);
    this.active.set(template.active !== false);
    this.questions.set(cloneQuestions(template.schema?.questions ?? []));
    this.savedIds = new Set(this.questions().map((question) => question.id));
  }

  private applyDuplicate(template: FormTemplateDetail): void {
    this.isNew.set(true);
    this.formId = null;
    this.name.set(this.transloco.translate('forms.copy_name', { name: template.name ?? '' }));
    this.description.set(template.description ?? '');
    this.version.set(null);
    this.questions.set(cloneQuestions(template.schema?.questions ?? []));
    // Una copia es una plantilla nueva: sus preguntas aún no tienen respuestas que proteger.
    this.savedIds = new Set();
  }

  retry(): void {
    if (this.sourceTemplateId) {
      this.loadTemplate(this.sourceTemplateId, !this.formId);
    }
  }

  /* ─────────────────────────── Preguntas ─────────────────────────── */

  addQuestion(type: FormQuestionType): void {
    if (this.questions().length >= FORM_MAX_QUESTIONS) {
      this.notify.error(this.transloco.translate('forms.validation.max_questions', { max: FORM_MAX_QUESTIONS }));
      return;
    }
    const taken = this.questions().map((question) => question.id);
    const question = newQuestion(type, uniqueQuestionId('pregunta', taken));
    this.questions.update((list) => [...list, question]);
  }

  removeQuestion(index: number): void {
    this.questions.update((list) => list.filter((_, position) => position !== index));
  }

  duplicateQuestion(index: number): void {
    const source = this.questions()[index];
    if (!source) return;
    if (this.questions().length >= FORM_MAX_QUESTIONS) {
      this.notify.error(this.transloco.translate('forms.validation.max_questions', { max: FORM_MAX_QUESTIONS }));
      return;
    }
    const label = this.transloco.translate('forms.copy_question', { label: source.label });
    const copy: FormQuestion = {
      ...source,
      label,
      id: uniqueQuestionId(label, this.questions().map((question) => question.id)),
      options: source.options ? [...source.options] : source.options,
    };
    this.questions.update((list) => {
      const next = [...list];
      next.splice(index + 1, 0, copy);
      return next;
    });
  }

  moveQuestion(index: number, delta: -1 | 1): void {
    const target = index + delta;
    const list = this.questions();
    if (target < 0 || target >= list.length) return;
    this.questions.update((current) => {
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  /**
   * En una pregunta nueva el `id` es el slug del enunciado, único entre las demás. En una ya
   * guardada el `id` no se toca: es la clave de sus respuestas.
   */
  setLabel(index: number, label: string): void {
    const current = this.questions()[index];
    if (current && this.savedIds.has(current.id)) {
      this.patch(index, { label });
      return;
    }
    const others = this.questions()
      .filter((_, position) => position !== index)
      .map((question) => question.id);
    this.patch(index, { label, id: uniqueQuestionId(label, others) });
  }

  setHelp(index: number, help: string): void {
    this.patch(index, { help: help || null });
  }

  setRequired(index: number, required: boolean): void {
    this.patch(index, { required });
  }

  setNoFutureDates(index: number, noFutureDates: boolean): void {
    this.patch(index, { noFutureDates });
  }

  setType(index: number, type: FormQuestionType): void {
    const current = this.questions()[index];
    if (!current || current.type === type) return;
    const fresh = newQuestion(type, current.id);
    this.patch(index, {
      ...fresh,
      label: current.label,
      help: current.help,
      required: current.required,
    });
  }

  setNumber(index: number, field: 'min' | 'max', value: number | string | null): void {
    this.patch(index, { [field]: toNumber(value) });
  }

  setUnit(index: number, unit: string): void {
    this.patch(index, { unit: unit || null });
  }

  setScaleLabel(index: number, field: 'minLabel' | 'maxLabel', value: string): void {
    this.patch(index, { [field]: value || null });
  }

  setOption(questionIndex: number, optionIndex: number, value: string): void {
    const question = this.questions()[questionIndex];
    if (!question) return;
    const options = [...(question.options ?? [])];
    options[optionIndex] = value;
    this.patch(questionIndex, { options });
  }

  addOption(questionIndex: number): void {
    const question = this.questions()[questionIndex];
    if (!question) return;
    this.patch(questionIndex, { options: [...(question.options ?? []), ''] });
  }

  removeOption(questionIndex: number, optionIndex: number): void {
    const question = this.questions()[questionIndex];
    if (!question) return;
    this.patch(questionIndex, {
      options: (question.options ?? []).filter((_, position) => position !== optionIndex),
    });
  }

  private patch(index: number, patch: Partial<FormQuestion>): void {
    const previous = this.questions()[index];
    this.questions.update((list) =>
      list.map((question, position) => (position === index ? { ...question, ...patch } : question))
    );
    // Editar la pregunta invalida el `detail` del backend que la señalaba.
    if (previous) {
      const currentId = this.questions()[index]?.id;
      const errors = this.serverErrors();
      if (errors[previous.id] || (currentId && errors[currentId])) {
        this.serverErrors.update((map) => {
          const next = { ...map };
          delete next[previous.id];
          if (currentId) delete next[currentId];
          return next;
        });
      }
    }
  }

  /* ─────────────────────────── Ayudas de plantilla ─────────────────────────── */

  isChoice(question: FormQuestion): boolean {
    return isChoiceType(question.type);
  }

  typeLabel(value: string): string {
    return this.transloco.translate(`forms.type_${String(value).toLowerCase()}`);
  }

  questionIssues(question: FormQuestion): FormQuestionIssue[] {
    if (!this.submitted()) return [];
    return this.issuesMap().get(question.id) ?? [];
  }

  formLevelIssues(): FormQuestionIssue[] {
    if (!this.submitted()) return [];
    return this.issuesMap().get('') ?? [];
  }

  serverError(question: FormQuestion): string | null {
    return this.serverErrors()[question.id] ?? null;
  }

  issueText(issue: FormQuestionIssue): string {
    return this.transloco.translate(`forms.validation.${issue.messageKey}`, issue.params ?? {});
  }

  /* ─────────────────────────── Guardado ─────────────────────────── */

  save(): void {
    this.submitted.set(true);
    this.serverErrors.set({});
    this.formError.set(null);

    const name = this.name().trim();
    if (!name) {
      this.formError.set(this.transloco.translate('forms.validation.name_required'));
      return;
    }
    if (this.hasErrors()) return;

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    const request: FormTemplateRequest = {
      name,
      description: this.description().trim() || null,
      schema: { questions: this.questions().map(toRequestQuestion) },
    };

    this.saving.set(true);
    const call = this.formId
      ? this.formService.updateTemplate(tenantId, this.formId, request)
      : this.formService.createTemplate(tenantId, request);

    call.subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.notify.success(this.transloco.translate('forms.saved'));
        if (!this.formId) {
          this.formId = saved?.id ?? null;
          this.isNew.set(false);
          this.applyTemplate(saved);
          if (this.formId) {
            void this.router.navigate(['/forms', this.formId], { replaceUrl: true });
          }
          return;
        }
        // Si el esquema cambió, el backend habrá creado la versión `n+1`.
        const previous = this.version();
        this.applyTemplate(saved);
        if (previous != null && saved?.version != null && saved.version > previous) {
          this.notify.success(
            this.transloco.translate('forms.version_created', { version: saved.version })
          );
        }
      },
      error: (error: HttpErrorResponse) => {
        this.saving.set(false);
        this.handleSaveError(error);
      },
    });
  }

  private handleSaveError(error: HttpErrorResponse): void {
    const code = problemDetailCode(error);
    const detail = problemDetailMessage(error);

    if (code !== FORM_SCHEMA_INVALID_CODE || !detail) {
      // El interceptor ya ha mostrado el mensaje del backend.
      return;
    }

    const match = this.matchQuestion(detail);
    if (match) {
      this.serverErrors.update((map) => ({ ...map, [match.id]: detail }));
      return;
    }
    this.formError.set(detail);
  }

  /** El `detail` del backend nombra la pregunta por `id` o por `label`. */
  private matchQuestion(detail: string): FormQuestion | null {
    const questions = this.questions();
    return (
      questions.find((question) => question.id && detail.includes(question.id)) ??
      questions.find((question) => question.label && detail.includes(question.label)) ??
      null
    );
  }

  back(): void {
    void this.router.navigate(['/forms']);
  }
}

function toNumber(value: number | string | null): number | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function cloneQuestions(questions: readonly FormQuestion[]): FormQuestion[] {
  return questions.map((question) => ({
    ...question,
    options: question.options ? [...question.options] : question.options,
  }));
}

/**
 * Solo se envían los campos que aplican al tipo: el backend valida el esquema
 * completo y un `min` colgando de un `DATE` no aporta nada.
 */
export function toRequestQuestion(question: FormQuestion): FormQuestion {
  const base: FormQuestion = {
    id: question.id.trim(),
    label: question.label.trim(),
    type: question.type,
    required: question.required === true,
  };

  const help = (question.help ?? '').trim();
  if (help) base.help = help;

  if (isChoiceType(question.type)) {
    base.options = (question.options ?? [])
      .map((option) => (option ?? '').trim())
      .filter((option) => option.length > 0);
  }

  if (question.type === 'NUMBER') {
    if (typeof question.min === 'number') base.min = question.min;
    if (typeof question.max === 'number') base.max = question.max;
    const unit = (question.unit ?? '').trim();
    if (unit) base.unit = unit;
  }

  if (question.type === 'DATE' && question.noFutureDates === true) {
    base.noFutureDates = true;
  }

  if (question.type === 'SCALE') {
    if (typeof question.min === 'number') base.min = question.min;
    if (typeof question.max === 'number') base.max = question.max;
    const minLabel = (question.minLabel ?? '').trim();
    const maxLabel = (question.maxLabel ?? '').trim();
    if (minLabel) base.minLabel = minLabel;
    if (maxLabel) base.maxLabel = maxLabel;
  }

  return base;
}
