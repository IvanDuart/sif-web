import {
  FormQuestion,
  FormSchema,
  formatFormAnswer,
  isFormAnswerMissing,
  slugifyQuestionId,
  uniqueQuestionId,
  validateFormSchema,
} from './form.model';

function question(overrides: Partial<FormQuestion>): FormQuestion {
  return { id: 'pregunta', label: 'Pregunta', type: 'SHORT_TEXT', ...overrides };
}

function schema(questions: FormQuestion[]): FormSchema {
  return { questions };
}

describe('form.model', () => {
  describe('slugifyQuestionId', () => {
    it('convierte el enunciado en un slug sin acentos', () => {
      expect(slugifyQuestionId('¿Cuántas comidas haces al día?')).toBe('cuantas-comidas-haces-al-dia');
    });

    it('nunca devuelve vacío', () => {
      expect(slugifyQuestionId('¿?')).toBe('pregunta');
    });

    it('recorta a 64 caracteres', () => {
      expect(slugifyQuestionId('a'.repeat(200)).length).toBeLessThanOrEqual(64);
    });
  });

  describe('uniqueQuestionId', () => {
    it('sufija cuando el slug ya existe', () => {
      expect(uniqueQuestionId('Peso', ['peso'])).toBe('peso-2');
      expect(uniqueQuestionId('Peso', ['peso', 'peso-2'])).toBe('peso-3');
    });

    it('usa el slug tal cual si está libre', () => {
      expect(uniqueQuestionId('Peso habitual', ['peso'])).toBe('peso-habitual');
    });
  });

  describe('validateFormSchema', () => {
    it('acepta un esquema con una pregunta de texto', () => {
      expect(validateFormSchema(schema([question({ label: 'Alergias' })]))).toEqual([]);
    });

    it('exige al menos una pregunta', () => {
      const issues = validateFormSchema(schema([]));
      expect(issues.map((issue) => issue.messageKey)).toContain('min_questions');
    });

    it('detecta etiquetas vacías e ids repetidos', () => {
      const issues = validateFormSchema(
        schema([question({ id: 'peso', label: '' }), question({ id: 'peso', label: 'Peso' })])
      );
      const keys = issues.map((issue) => issue.messageKey);
      expect(keys).toContain('label_required');
      expect(keys).toContain('id_duplicate');
    });

    it('valida las opciones de elección', () => {
      const issues = validateFormSchema(
        schema([question({ type: 'SINGLE_CHOICE', options: ['Sí'] })])
      );
      expect(issues.map((issue) => issue.messageKey)).toContain('options_count');

      const duplicated = validateFormSchema(
        schema([question({ type: 'MULTI_CHOICE', options: ['Sí', 'Sí'] })])
      );
      expect(duplicated.map((issue) => issue.messageKey)).toContain('options_unique');
    });

    it('valida el rango de la escala', () => {
      expect(
        validateFormSchema(schema([question({ type: 'SCALE', min: 10, max: 1 })]))
          .map((issue) => issue.messageKey)
      ).toContain('scale_order');

      expect(
        validateFormSchema(schema([question({ type: 'SCALE', min: 1, max: 25 })]))
          .map((issue) => issue.messageKey)
      ).toContain('scale_span');

      expect(
        validateFormSchema(schema([question({ type: 'SCALE', min: 1.5, max: 5 })]))
          .map((issue) => issue.messageKey)
      ).toContain('scale_integers');
    });

    it('valida el rango numérico', () => {
      expect(
        validateFormSchema(schema([question({ type: 'NUMBER', min: 10, max: 5 })]))
          .map((issue) => issue.messageKey)
      ).toContain('number_range');
    });
  });

  describe('respuestas', () => {
    it('marca como no contestadas las ausentes, nulas, vacías y en blanco', () => {
      expect(isFormAnswerMissing(undefined)).toBeTrue();
      expect(isFormAnswerMissing(null)).toBeTrue();
      expect(isFormAnswerMissing('   ')).toBeTrue();
      expect(isFormAnswerMissing([])).toBeTrue();
      expect(isFormAnswerMissing(0)).toBeFalse();
      expect(isFormAnswerMissing(false)).toBeFalse();
    });

    it('formatea números con unidad y listas', () => {
      expect(formatFormAnswer(question({ type: 'NUMBER', unit: 'kg' }), 72.5)).toBe('72.5 kg');
      expect(formatFormAnswer(question({ type: 'MULTI_CHOICE' }), ['Desayuno', 'Cena'])).toBe(
        'Desayuno, Cena'
      );
      expect(formatFormAnswer(question({ type: 'SHORT_TEXT' }), '  ')).toBeNull();
    });
  });
});
