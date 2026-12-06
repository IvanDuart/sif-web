import { FormAssignmentSummary, FormQuestion, FormSchema } from '../../core/api/models/form.model';
import {
  asNumber,
  dueState,
  formDraftStore,
  groupPatientForms,
  isFormDay,
  questionInDetail,
  serializeFormAnswers,
  validateFormAnswers,
} from './form-answers';

const q = (overrides: Partial<FormQuestion> & Pick<FormQuestion, 'id' | 'type'>): FormQuestion => ({
  label: overrides.id,
  ...overrides,
});

const schema: FormSchema = {
  questions: [
    q({ id: 'name', type: 'SHORT_TEXT', required: true }),
    q({ id: 'notes', type: 'LONG_TEXT' }),
    q({ id: 'weight', type: 'NUMBER', min: 30, max: 300, unit: 'kg' }),
    q({ id: 'birth', type: 'DATE', noFutureDates: true }),
    q({ id: 'smoker', type: 'YES_NO', required: true }),
    q({ id: 'goal', type: 'SINGLE_CHOICE', options: ['Perder', 'Ganar'] }),
    q({ id: 'meals', type: 'MULTI_CHOICE', options: ['Desayuno', 'Comida', 'Cena'] }),
    q({ id: 'hunger', type: 'SCALE', min: 1, max: 5 }),
  ],
};

const summary = (overrides: Partial<FormAssignmentSummary>): FormAssignmentSummary => ({
  id: 'a',
  formId: 'f',
  formName: 'Form',
  version: 1,
  status: 'PENDING',
  dueDate: null,
  createdAt: '2026-12-01T10:00:00Z',
  completedAt: null,
  assignedBy: null,
  ...overrides,
});

describe('form-answers', () => {
  const today = '2026-12-06';

  describe('validateFormAnswers', () => {
    it('marks required questions left blank', () => {
      expect(validateFormAnswers(schema, { name: '  ' }, today)).toEqual({ name: 'required', smoker: 'required' });
    });

    it('accepts a complete, valid set of answers', () => {
      const answers = {
        name: 'Ana',
        weight: '72,5',
        birth: '1990-05-01',
        smoker: false,
        goal: 'Perder',
        meals: ['Cena'],
        hunger: 3,
      };
      expect(validateFormAnswers(schema, answers, today)).toEqual({});
    });

    it('checks ranges, dates, options and integers', () => {
      const errors = validateFormAnswers(
        schema,
        {
          name: 'x'.repeat(501),
          smoker: true,
          weight: '12',
          birth: '2027-01-01',
          goal: 'Otra',
          meals: ['Cena', 'Cena'],
          hunger: 2.5,
        },
        today
      );
      expect(errors).toEqual({
        name: 'too_long',
        weight: 'out_of_range',
        birth: 'future_date',
        goal: 'invalid_option',
        meals: 'invalid_selection',
        hunger: 'not_an_integer',
      });
    });

    it('rejects impossible calendar days and non-numbers', () => {
      const errors = validateFormAnswers(schema, { name: 'a', smoker: true, birth: '2026-02-31', weight: 'abc' }, today);
      expect(errors['birth']).toBe('not_a_date');
      expect(errors['weight']).toBe('not_a_number');
    });

    it('ignores question types the web does not know', () => {
      const withUnknown = { questions: [q({ id: 'sig', type: 'SIGNATURE' as never, required: true })] };
      expect(validateFormAnswers(withUnknown, {}, today)).toEqual({});
    });
  });

  describe('serializeFormAnswers', () => {
    it('drops blanks and unknown keys, trims text and parses numbers', () => {
      expect(
        serializeFormAnswers(schema, {
          name: '  Ana ',
          notes: '   ',
          weight: '72,5',
          hunger: '4',
          meals: [],
          stray: 'x',
          smoker: false,
        })
      ).toEqual({ name: 'Ana', weight: 72.5, hunger: 4, smoker: false });
    });
  });

  it('asNumber accepts a decimal comma and rejects garbage', () => {
    expect(asNumber('72,5')).toBe(72.5);
    expect(asNumber('1e3')).toBeNull();
    expect(asNumber('')).toBeNull();
  });

  it('isFormDay only accepts real days', () => {
    expect(isFormDay('2024-02-29')).toBeTrue();
    expect(isFormDay('2026-02-29')).toBeFalse();
    expect(isFormDay('06/12/2026')).toBeFalse();
  });

  describe('dueState', () => {
    it('is soon within three days and overdue after the day', () => {
      expect(dueState(summary({ dueDate: '2026-12-09' }), today)).toBe('soon');
      expect(dueState(summary({ dueDate: '2026-12-10' }), today)).toBe('none');
      expect(dueState(summary({ dueDate: '2026-12-05' }), today)).toBe('overdue');
      expect(dueState(summary({ dueDate: '2026-12-06' }), today)).toBe('soon');
    });

    it('does not apply once completed', () => {
      expect(dueState(summary({ dueDate: '2026-12-01', status: 'COMPLETED' }), today)).toBe('none');
    });
  });

  it('groups pending by due date and hides cancelled ones', () => {
    const groups = groupPatientForms([
      summary({ id: 'no-due', createdAt: '2026-12-03T00:00:00Z' }),
      summary({ id: 'later', dueDate: '2026-12-20' }),
      summary({ id: 'sooner', dueDate: '2026-12-08' }),
      summary({ id: 'done-old', status: 'COMPLETED', completedAt: '2026-11-01T00:00:00Z' }),
      summary({ id: 'done-new', status: 'COMPLETED', completedAt: '2026-12-01T00:00:00Z' }),
      summary({ id: 'gone', status: 'CANCELLED' }),
    ]);
    expect(groups.pending.map((item) => item.id)).toEqual(['sooner', 'later', 'no-due']);
    expect(groups.completed.map((item) => item.id)).toEqual(['done-new', 'done-old']);
  });

  it('finds the question named in a backend detail', () => {
    expect(questionInDetail(schema, 'Respuesta inválida en weight: fuera de rango')).toBe('weight');
    expect(questionInDetail(schema, 'Algo falló')).toBeNull();
  });

  describe('formDraftStore', () => {
    let store: Record<string, string>;
    let storage: Storage;

    beforeEach(() => {
      store = {};
      storage = {
        getItem: (key: string) => store[key] ?? null,
        setItem: (key: string, value: string) => (store[key] = value),
        removeItem: (key: string) => delete store[key],
      } as unknown as Storage;
    });

    it('round-trips, clears and tolerates corrupt drafts', () => {
      formDraftStore.save('a1', { name: 'Ana' }, storage);
      expect(formDraftStore.load('a1', storage)).toEqual({ name: 'Ana' });
      formDraftStore.clear('a1', storage);
      expect(formDraftStore.load('a1', storage)).toBeNull();
      store['form-draft:a1'] = '{nope';
      expect(formDraftStore.load('a1', storage)).toBeNull();
    });
  });
});
