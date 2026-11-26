/**
 * Formularios y cuestionarios versionados (Fase 1C · C2).
 *
 * Un formulario **no** sustituye a la anamnesis. Cada plantilla tiene versiones
 * de esquema inmutables: cambiar el esquema crea la versión `n+1`, y cada
 * asignación conserva la versión que vio el paciente.
 */

export type FormQuestionType =
  | 'SHORT_TEXT'
  | 'LONG_TEXT'
  | 'NUMBER'
  | 'DATE'
  | 'YES_NO'
  | 'SINGLE_CHOICE'
  | 'MULTI_CHOICE'
  | 'SCALE';

export const FORM_QUESTION_TYPES: readonly FormQuestionType[] = [
  'SHORT_TEXT',
  'LONG_TEXT',
  'NUMBER',
  'DATE',
  'YES_NO',
  'SINGLE_CHOICE',
  'MULTI_CHOICE',
  'SCALE',
];

/** Una pregunta del esquema. `required` ausente o `null` equivale a `false`. */
export interface FormQuestion {
  /** Único en el formulario, no vacío, máx. 64. La web lo genera desde el `label`. */
  id: string;
  /** No vacío, máx. 300. */
  label: string;
  help?: string | null;
  required?: boolean | null;
  type: FormQuestionType;
  /** `SINGLE_CHOICE` / `MULTI_CHOICE`: entre 2 y 50, únicas y no vacías. */
  options?: string[] | null;
  /** `NUMBER` / `SCALE`: enteros en `SCALE` y `min < max` con `max - min <= 20`. */
  min?: number | null;
  max?: number | null;
  /** Sufijo de `NUMBER` (kg, cm…). */
  unit?: string | null;
  /** Etiquetas de los extremos de `SCALE`. */
  minLabel?: string | null;
  maxLabel?: string | null;
  /** `DATE`: la respuesta no puede ser una fecha futura (p. ej. fecha de nacimiento). */
  noFutureDates?: boolean | null;
}

export interface FormSchema {
  questions: FormQuestion[];
}

/** Plantilla del listado (`GET /forms`): la última versión, sin esquema. */
export interface FormTemplateSummary {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
  version: number;
  questionCount: number;
  createdAt: string;
}

/** Detalle (`GET /forms/{formId}`): la última versión, con esquema. */
export interface FormTemplateDetail extends Omit<FormTemplateSummary, 'questionCount'> {
  schema: FormSchema;
}

/** Cuerpo de `POST /forms` y `PUT /forms/{formId}`. */
export interface FormTemplateRequest {
  /** Obligatorio, máx. 200. */
  name: string;
  description?: string | null;
  schema: FormSchema;
}

export type FormAssignmentStatus = 'PENDING' | 'COMPLETED' | 'CANCELLED';

export const FORM_ASSIGNMENT_STATUSES: readonly FormAssignmentStatus[] = [
  'PENDING',
  'COMPLETED',
  'CANCELLED',
];

export interface FormAssignmentAuthor {
  id: string;
  firstName: string | null;
  lastName: string | null;
}

/** Resumen de una asignación (`POST /users/{userId}/form-assignments`, listado). */
export interface FormAssignmentSummary {
  id: string;
  formId: string;
  formName: string;
  /** Versión del esquema que vio el paciente. */
  version: number;
  status: FormAssignmentStatus;
  dueDate: string | null;
  createdAt: string;
  completedAt: string | null;
  assignedBy: FormAssignmentAuthor | null;
}

/** Valores admitidos en `answers`, indexados por el `id` de la pregunta. */
export type FormAnswerValue = string | number | boolean | string[] | null;

export type FormAnswers = Record<string, FormAnswerValue>;

export interface FormResponse {
  answers: FormAnswers;
  submittedAt: string;
}

/** Detalle (`GET /form-assignments/{id}`): resumen + esquema de la versión + respuesta. */
export interface FormAssignmentDetail extends FormAssignmentSummary {
  patientId: string;
  schema: FormSchema;
  response: FormResponse | null;
}

/** Cuerpo de `POST /users/{userId}/form-assignments`. */
export interface FormAssignmentRequest {
  formId: string;
  /** `yyyy-MM-dd`; en el pasado da `400 error.form_due_date_past`. */
  dueDate?: string | null;
}

/* ─────────────────────────── Códigos de error ─────────────────────────── */

export const FORM_SCHEMA_INVALID_CODE = 'error.form_schema_invalid';
export const FORM_ANSWERS_INVALID_CODE = 'error.form_answers_invalid';
export const FORM_DUE_DATE_PAST_CODE = 'error.form_due_date_past';
export const FORM_TARGET_NOT_PATIENT_CODE = 'error.form_target_not_patient';
export const FORM_PATIENT_NOT_ACTIVE_CODE = 'error.form_patient_not_active';
export const FORM_INACTIVE_CODE = 'error.form_inactive';
export const FORM_ASSIGNMENT_NOT_PENDING_CODE = 'error.form_assignment_not_pending';

/* ─────────────────────────── Reglas del esquema ─────────────────────────── */

export const FORM_MAX_QUESTIONS = 100;
export const FORM_MAX_QUESTION_ID_LENGTH = 64;
export const FORM_MAX_QUESTION_LABEL_LENGTH = 300;
export const FORM_MAX_OPTIONS = 50;
export const FORM_MIN_OPTIONS = 2;
export const FORM_MAX_SCALE_SPAN = 20;
export const FORM_MAX_SHORT_TEXT = 500;
export const FORM_MAX_LONG_TEXT = 5000;

export function isChoiceType(type: FormQuestionType): boolean {
  return type === 'SINGLE_CHOICE' || type === 'MULTI_CHOICE';
}

/** Una incidencia de validación del esquema, con la pregunta afectada. */
export interface FormQuestionIssue {
  /** `''` cuando la incidencia es de todo el formulario. */
  questionId: string;
  /** Clave i18n bajo `forms.validation.`. */
  messageKey: string;
  params?: Record<string, string | number>;
}

function isInt(value: number | null | undefined): boolean {
  return typeof value === 'number' && Number.isInteger(value);
}

/**
 * Réplica de las reglas del backend para avisar antes de enviar. El backend
 * sigue siendo la autoridad: un `400 error.form_schema_invalid` se pinta en la
 * pregunta que indica su `detail`.
 */
export function validateFormSchema(schema: FormSchema | null | undefined): FormQuestionIssue[] {
  const issues: FormQuestionIssue[] = [];
  const questions = schema?.questions ?? [];

  if (questions.length < 1) {
    issues.push({ questionId: '', messageKey: 'min_questions', params: { min: 1 } });
    return issues;
  }
  if (questions.length > FORM_MAX_QUESTIONS) {
    issues.push({
      questionId: '',
      messageKey: 'max_questions',
      params: { max: FORM_MAX_QUESTIONS },
    });
  }

  const seen = new Set<string>();

  for (const question of questions) {
    const id = (question.id ?? '').trim();
    const label = (question.label ?? '').trim();

    if (!id) {
      issues.push({ questionId: question.id, messageKey: 'id_required' });
    } else if (id.length > FORM_MAX_QUESTION_ID_LENGTH) {
      issues.push({
        questionId: question.id,
        messageKey: 'id_too_long',
        params: { max: FORM_MAX_QUESTION_ID_LENGTH },
      });
    } else if (seen.has(id)) {
      issues.push({ questionId: question.id, messageKey: 'id_duplicate', params: { id } });
    }
    seen.add(id);

    if (!label) {
      issues.push({ questionId: question.id, messageKey: 'label_required' });
    } else if (label.length > FORM_MAX_QUESTION_LABEL_LENGTH) {
      issues.push({
        questionId: question.id,
        messageKey: 'label_too_long',
        params: { max: FORM_MAX_QUESTION_LABEL_LENGTH },
      });
    }

    if (isChoiceType(question.type)) {
      const options = question.options ?? [];
      const trimmed = options.map((option) => (option ?? '').trim()).filter((option) => option.length > 0);
      if (trimmed.length < FORM_MIN_OPTIONS || trimmed.length > FORM_MAX_OPTIONS) {
        issues.push({
          questionId: question.id,
          messageKey: 'options_count',
          params: { min: FORM_MIN_OPTIONS, max: FORM_MAX_OPTIONS },
        });
      }
      if (new Set(trimmed).size !== trimmed.length) {
        issues.push({ questionId: question.id, messageKey: 'options_unique' });
      }
    }

    if (question.type === 'SCALE') {
      const { min, max } = question;
      if (!isInt(min) || !isInt(max)) {
        issues.push({ questionId: question.id, messageKey: 'scale_integers' });
      } else if (min! >= max!) {
        issues.push({ questionId: question.id, messageKey: 'scale_order' });
      } else if (max! - min! > FORM_MAX_SCALE_SPAN) {
        issues.push({
          questionId: question.id,
          messageKey: 'scale_span',
          params: { max: FORM_MAX_SCALE_SPAN },
        });
      }
    }

    if (
      question.type === 'NUMBER' &&
      typeof question.min === 'number' &&
      typeof question.max === 'number' &&
      question.min > question.max
    ) {
      issues.push({ questionId: question.id, messageKey: 'number_range' });
    }
  }

  return issues;
}

/** Incidencias agrupadas por `id` de pregunta (clave `''` = formulario). */
export function issuesByQuestion(issues: readonly FormQuestionIssue[]): Map<string, FormQuestionIssue[]> {
  const map = new Map<string, FormQuestionIssue[]>();
  for (const issue of issues) {
    const list = map.get(issue.questionId) ?? [];
    list.push(issue);
    map.set(issue.questionId, list);
  }
  return map;
}

/**
 * `id` de pregunta a partir del `label`: minúsculas, sin acentos y con guiones.
 * Nunca vacío (`pregunta`) y recortado a 64 caracteres.
 */
export function slugifyQuestionId(label: string): string {
  const base = (label ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, FORM_MAX_QUESTION_ID_LENGTH - 4);
  return base || 'pregunta';
}

/** Añade el sufijo `-2`, `-3`… necesario para que el `id` sea único. */
export function uniqueQuestionId(base: string, taken: readonly string[]): string {
  const used = new Set(taken);
  const slug = slugifyQuestionId(base);
  if (!used.has(slug)) return slug;
  let index = 2;
  let candidate = `${slug}-${index}`;
  while (used.has(candidate)) {
    index += 1;
    candidate = `${slug}-${index}`;
  }
  return candidate;
}

/** Pregunta vacía con los valores por defecto de cada tipo. */
export function newQuestion(type: FormQuestionType, id: string): FormQuestion {
  const question: FormQuestion = { id, label: '', required: false, type };
  switch (type) {
    case 'SINGLE_CHOICE':
    case 'MULTI_CHOICE':
      question.options = ['', ''];
      break;
    case 'SCALE':
      question.min = 1;
      question.max = 10;
      break;
    case 'NUMBER':
      question.min = null;
      question.max = null;
      question.unit = null;
      break;
    default:
      break;
  }
  return question;
}

/** Respuesta legible para el profesional: `null` si no la contestó. */
export function formatFormAnswer(question: FormQuestion, value: FormAnswerValue | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.length ? value.join(', ') : null;
  if (typeof value === 'boolean') return null; // lo resuelve la plantilla (sí/no traducido)
  if (typeof value === 'number') {
    return question.unit ? `${value} ${question.unit}` : String(value);
  }
  const text = String(value).trim();
  return text.length ? text : null;
}

/** La pregunta no se contestó: ausente, `null`, vacía o en blanco. */
export function isFormAnswerMissing(value: FormAnswerValue | undefined): boolean {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'string') return value.trim().length === 0;
  return false;
}
