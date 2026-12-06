import {
  FORM_MAX_LONG_TEXT,
  FORM_MAX_SHORT_TEXT,
  FORM_QUESTION_TYPES,
  FormAnswers,
  FormAnswerValue,
  FormAssignmentSummary,
  FormQuestion,
  FormSchema,
  isFormAnswerMissing,
} from '../../core/api/models/form.model';

/**
 * Respuestas del paciente: validación, serialización y orden del listado.
 *
 * Réplica de lo que hace la app (`form_answers.dart`) y de lo que exige el
 * backend (`400 error.form_answers_invalid`): así se señala la pregunta
 * concreta antes de mandar una petición que va a fallar. El backend sigue
 * siendo la autoridad.
 */

/** Motivo por el que una respuesta no vale; clave i18n bajo `my_forms.errors.`. */
export type FormAnswerError =
  | 'required'
  | 'not_text'
  | 'too_long'
  | 'not_a_number'
  | 'out_of_range'
  | 'not_a_date'
  | 'future_date'
  | 'yes_no'
  | 'invalid_option'
  | 'invalid_selection'
  | 'not_an_integer';

/** Urgencia de la fecha límite. Es informativa: no impide responder. */
export type FormDueState = 'none' | 'soon' | 'overdue';

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Preguntas que la web sabe pintar. Un tipo nuevo del backend se omite: sin
 * control no hay forma de contestarlo y, si fuera obligatorio, bloquearía el
 * envío.
 */
export function answerableQuestions(schema: FormSchema | null | undefined): FormQuestion[] {
  return (schema?.questions ?? []).filter((question) => FORM_QUESTION_TYPES.includes(question.type));
}

export function maxLengthOf(question: FormQuestion): number {
  return question.type === 'LONG_TEXT' ? FORM_MAX_LONG_TEXT : FORM_MAX_SHORT_TEXT;
}

/** `yyyy-MM-dd` local, sin pasar por UTC. */
export function formDay(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Día de calendario válido: rechaza `2026-02-31`, que `Date` desbordaría. */
export function isFormDay(value: string): boolean {
  if (!DAY_PATTERN.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Acepta coma decimal: el paciente escribe «72,5». */
export function asNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim().replace(',', '.');
  if (!text || !/^-?\d+(\.\d+)?$/.test(text)) return null;
  return Number(text);
}

function asInteger(value: unknown): number | null {
  const number = asNumber(value);
  return number !== null && Number.isInteger(number) ? number : null;
}

function validateValue(question: FormQuestion, value: FormAnswerValue, today: string): FormAnswerError | null {
  switch (question.type) {
    case 'SHORT_TEXT':
    case 'LONG_TEXT':
      if (typeof value !== 'string') return 'not_text';
      return value.trim().length > maxLengthOf(question) ? 'too_long' : null;

    case 'NUMBER': {
      const number = asNumber(value);
      if (number === null) return 'not_a_number';
      if (typeof question.min === 'number' && number < question.min) return 'out_of_range';
      if (typeof question.max === 'number' && number > question.max) return 'out_of_range';
      return null;
    }

    case 'DATE':
      if (typeof value !== 'string' || !isFormDay(value.trim())) return 'not_a_date';
      return question.noFutureDates && value.trim() > today ? 'future_date' : null;

    case 'YES_NO':
      return typeof value === 'boolean' ? null : 'yes_no';

    case 'SINGLE_CHOICE':
      return typeof value === 'string' && (question.options ?? []).includes(value.trim()) ? null : 'invalid_option';

    case 'MULTI_CHOICE': {
      if (!Array.isArray(value) || value.length === 0) return 'invalid_selection';
      const options = question.options ?? [];
      const unique = new Set(value);
      return unique.size === value.length && value.every((item) => options.includes(item)) ? null : 'invalid_selection';
    }

    case 'SCALE': {
      const integer = asInteger(value);
      if (integer === null) return 'not_an_integer';
      if (typeof question.min === 'number' && integer < question.min) return 'out_of_range';
      if (typeof question.max === 'number' && integer > question.max) return 'out_of_range';
      return null;
    }

    default:
      return null;
  }
}

/** Errores por `id` de pregunta. Vacío = se puede enviar. */
export function validateFormAnswers(
  schema: FormSchema | null | undefined,
  answers: FormAnswers,
  today: string = formDay(new Date())
): Record<string, FormAnswerError> {
  const errors: Record<string, FormAnswerError> = {};
  for (const question of answerableQuestions(schema)) {
    const value = answers[question.id];
    if (isFormAnswerMissing(value)) {
      if (question.required === true) errors[question.id] = 'required';
      continue;
    }
    const error = validateValue(question, value!, today);
    if (error) errors[question.id] = error;
  }
  return errors;
}

/**
 * Deja `answers` listo para el contrato: solo preguntas del esquema, sin
 * opcionales vacías, textos recortados, números como número y fechas
 * `yyyy-MM-dd`. Un valor que no se puede convertir se deja tal cual para que la
 * validación lo señale.
 */
export function serializeFormAnswers(schema: FormSchema | null | undefined, raw: FormAnswers): FormAnswers {
  const answers: FormAnswers = {};
  for (const question of answerableQuestions(schema)) {
    const value = raw[question.id];
    if (isFormAnswerMissing(value)) continue;

    switch (question.type) {
      case 'SHORT_TEXT':
      case 'LONG_TEXT':
      case 'DATE':
      case 'SINGLE_CHOICE':
        answers[question.id] = typeof value === 'string' ? value.trim() : value!;
        break;
      case 'NUMBER':
      case 'SCALE':
        answers[question.id] = asNumber(value) ?? value!;
        break;
      case 'MULTI_CHOICE':
        answers[question.id] = Array.isArray(value)
          ? Array.from(new Set(value.map((item) => item.trim()).filter((item) => item.length > 0)))
          : value!;
        break;
      default:
        answers[question.id] = value!;
    }
  }
  return answers;
}

/**
 * «Vence pronto» si quedan `soonDays` días o menos, contando hoy. La hora no
 * cuenta: la fecha límite es un día. Solo aplica a las pendientes.
 */
export function dueState(
  assignment: Pick<FormAssignmentSummary, 'status' | 'dueDate'>,
  today: string = formDay(new Date()),
  soonDays = 3
): FormDueState {
  const due = assignment.dueDate?.slice(0, 10);
  if (!due || assignment.status !== 'PENDING' || !isFormDay(due)) return 'none';
  const days = Math.round((dayValue(due) - dayValue(today)) / 86_400_000);
  if (days < 0) return 'overdue';
  return days <= soonDays ? 'soon' : 'none';
}

function dayValue(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date);
}

export interface PatientFormGroups {
  pending: FormAssignmentSummary[];
  completed: FormAssignmentSummary[];
}

/**
 * Pendientes (lo que antes vence arriba; sin fecha, al final) y completadas
 * (las más recientes arriba). Las canceladas no se enseñan: no se pueden abrir
 * ni responder, como en la app.
 */
export function groupPatientForms(assignments: readonly FormAssignmentSummary[]): PatientFormGroups {
  const pending = assignments
    .filter((item) => item.status === 'PENDING')
    .sort((a, b) => {
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) return a.dueDate < b.dueDate ? -1 : 1;
      return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
    });
  const completed = assignments
    .filter((item) => item.status === 'COMPLETED')
    .sort((a, b) => (b.completedAt ?? b.createdAt ?? '').localeCompare(a.completedAt ?? a.createdAt ?? ''));
  return { pending, completed };
}

/**
 * El `detail` de un `400 error.form_answers_invalid` nombra la pregunta que
 * falla. Devuelve su `id` si se reconoce, para anclar ahí el texto.
 */
export function questionInDetail(schema: FormSchema | null | undefined, detail: string | null | undefined): string | null {
  const text = detail?.trim();
  if (!text) return null;
  for (const question of answerableQuestions(schema)) {
    if (text.includes(question.id) || (question.label && text.includes(question.label))) return question.id;
  }
  return null;
}

/* ─────────────────────────── Borrador ─────────────────────────── */

const DRAFT_PREFIX = 'form-draft:';

/**
 * Borrador de un formulario a medias, por asignación. Va en `sessionStorage`,
 * no en `localStorage`: son respuestas de salud y la web puede abrirse en un
 * ordenador compartido. Sobrevive a una recarga y desaparece al cerrar la
 * pestaña. Uno ilegible se descarta: no debe impedir rellenar el formulario.
 */
export const formDraftStore = {
  load(assignmentId: string, storage: Storage | null = safeSessionStorage()): FormAnswers | null {
    const raw = storage?.getItem(DRAFT_PREFIX + assignmentId);
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as FormAnswers) : null;
    } catch {
      return null;
    }
  },
  save(assignmentId: string, answers: FormAnswers, storage: Storage | null = safeSessionStorage()): void {
    try {
      storage?.setItem(DRAFT_PREFIX + assignmentId, JSON.stringify(answers));
    } catch {
      // Sin espacio o almacenamiento bloqueado: el borrador no es imprescindible.
    }
  },
  clear(assignmentId: string, storage: Storage | null = safeSessionStorage()): void {
    storage?.removeItem(DRAFT_PREFIX + assignmentId);
  },
};

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}
