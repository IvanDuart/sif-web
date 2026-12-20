import { RecurrenceRequest } from '../../core/api/models/recurrence.model';
import {
  adaptToStart,
  defaultRecurrence,
  describeRecurrence,
  isLastWeekdayOfMonth,
  monthlyOptions,
  remainingCount,
  toRecurrenceRequest,
  validateRecurrence,
  weekdayPosition,
} from './recurrence';

/** Textos de `es.json` necesarios para el resumen (copiados, para no depender de la carga de i18n). */
const ES: Record<string, string> = {
  'recurrence.on_day': 'el día {{day}}',
  'recurrence.on_position': 'el {{ordinal}} {{weekday}}',
  'recurrence.on_last': 'el último {{weekday}}',
  'recurrence.ordinal_1': 'primer',
  'recurrence.ordinal_2': 'segundo',
  'recurrence.ordinal_3': 'tercer',
  'recurrence.ordinal_4': 'cuarto',
  'recurrence.ordinal_5': 'quinto',
  'recurrence.summary': '{{rule}}, {{end}}',
  'recurrence.summary_daily_one': 'Cada día',
  'recurrence.summary_daily_many': 'Cada {{n}} días',
  'recurrence.summary_workdays': 'Cada día laborable (lunes a viernes)',
  'recurrence.summary_weekly_one': 'Cada semana el {{days}}',
  'recurrence.summary_weekly_many': 'Cada {{n}} semanas el {{days}}',
  'recurrence.summary_monthly_one': 'Cada mes {{on}}',
  'recurrence.summary_monthly_many': 'Cada {{n}} meses {{on}}',
  'recurrence.summary_yearly_one': 'Cada año el {{date}}',
  'recurrence.summary_yearly_many': 'Cada {{n}} años el {{date}}',
  'recurrence.summary_end_never': 'sin fin',
  'recurrence.summary_end_until': 'hasta el {{date}}',
  'recurrence.summary_end_count': '{{n}} veces',
};

function t(key: string, params: Record<string, unknown> = {}): string {
  const template = ES[key] ?? key;
  return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ''));
}

function rule(changes: Partial<RecurrenceRequest>): RecurrenceRequest {
  return { ...defaultRecurrence('note'), ...changes };
}

describe('recurrence', () => {
  describe('monthlyOptions', () => {
    it('ofrece «el día» y «el N-ésimo día de la semana» calculados de la fecha', () => {
      // 1 de diciembre de 2026: martes.
      const options = monthlyOptions(new Date(2026, 11, 1, 9, 0));
      expect(options.map(o => o.mode)).toEqual(['DAY_OF_MONTH', 'WEEKDAY_POSITION']);
      expect(options[0].day).toBe(1);
      expect(options[1].position).toBe(1);
      expect(options[1].weekday).toBe('TUESDAY');
    });

    it('añade «el último» solo si la fecha cae en los últimos 7 días del mes', () => {
      // 25 de diciembre de 2026: viernes, 4.º del mes y también el último.
      const last = monthlyOptions(new Date(2026, 11, 25));
      expect(last.map(o => o.mode)).toEqual(['DAY_OF_MONTH', 'WEEKDAY_POSITION', 'LAST_WEEKDAY']);
      expect(last[2].weekday).toBe('FRIDAY');
      expect(last[1].position).toBe(4);

      // 24 de diciembre: quedan 7 días después, hay otro jueves el 31.
      expect(monthlyOptions(new Date(2026, 11, 24)).length).toBe(2);
    });

    it('tiene en cuenta la longitud de cada mes', () => {
      // Febrero de 2027 tiene 28 días: el 22 ya es la última semana.
      expect(isLastWeekdayOfMonth(new Date(2027, 1, 22))).toBeTrue();
      expect(isLastWeekdayOfMonth(new Date(2027, 1, 21))).toBeFalse();
      // Febrero de 2028 (bisiesto) tiene 29.
      expect(isLastWeekdayOfMonth(new Date(2028, 1, 22))).toBeFalse();
      expect(isLastWeekdayOfMonth(new Date(2028, 1, 23))).toBeTrue();
    });

    it('calcula la posición con ceil(día/7)', () => {
      expect(weekdayPosition(new Date(2026, 0, 7))).toBe(1);
      expect(weekdayPosition(new Date(2026, 0, 8))).toBe(2);
      expect(weekdayPosition(new Date(2026, 0, 29))).toBe(5);
    });
  });

  describe('adaptToStart', () => {
    it('vuelve al día del mes si «el último» ya no aplica a la nueva fecha', () => {
      const monthlyLast = rule({ frequency: 'MONTHLY', monthlyBy: 'LAST_WEEKDAY' });
      expect(adaptToStart(monthlyLast, new Date(2026, 11, 25))).toBe(monthlyLast);
      expect(adaptToStart(monthlyLast, new Date(2026, 11, 4)).monthlyBy).toBe('DAY_OF_MONTH');
    });
  });

  describe('validateRecurrence', () => {
    const start = new Date(2026, 11, 1, 9, 0);

    it('las citas no admiten «Nunca» ni más de 52', () => {
      expect(validateRecurrence(rule({ endType: 'NEVER' }), start, 'appointment')).toBe('recurrence.end_required');
      expect(validateRecurrence(rule({ endType: 'NEVER' }), start, 'note')).toBeNull();
      expect(validateRecurrence(rule({ endType: 'COUNT', count: 53 }), start, 'appointment'))
        .toBe('recurrence.invalid_count_appointment');
      expect(validateRecurrence(rule({ endType: 'COUNT', count: 53 }), start, 'note')).toBeNull();
    });

    it('rechaza intervalo, fecha de fin o número fuera de rango', () => {
      expect(validateRecurrence(rule({ interval: 0 }), start, 'note')).toBe('recurrence.invalid_interval');
      expect(validateRecurrence(rule({ interval: 100 }), start, 'note')).toBe('recurrence.invalid_interval');
      expect(validateRecurrence(rule({ endType: 'UNTIL', until: '2026-11-30' }), start, 'note'))
        .toBe('recurrence.invalid_until');
      expect(validateRecurrence(rule({ endType: 'UNTIL', until: '2026-12-01' }), start, 'note')).toBeNull();
      expect(validateRecurrence(rule({ endType: 'COUNT', count: 1 }), start, 'note')).toBe('recurrence.invalid_count');
    });
  });

  describe('toRecurrenceRequest', () => {
    it('envía solo los campos que aplican e incluye el día de inicio en las semanales', () => {
      // Miércoles.
      const start = new Date(2026, 11, 2, 9, 0);
      const weekly = toRecurrenceRequest(
        rule({ byDays: ['MONDAY'], monthlyBy: 'LAST_WEEKDAY', endType: 'COUNT', count: 5, until: '2027-01-01' }),
        start
      );
      expect(weekly.byDays).toEqual(['MONDAY', 'WEDNESDAY']);
      expect(weekly.monthlyBy).toBeNull();
      expect(weekly.until).toBeNull();
      expect(weekly.count).toBe(5);

      const monthly = toRecurrenceRequest(rule({ frequency: 'MONTHLY', byDays: ['MONDAY'], endType: 'NEVER', count: 3 }), start);
      expect(monthly.byDays).toBeNull();
      expect(monthly.monthlyBy).toBe('DAY_OF_MONTH');
      expect(monthly.count).toBeNull();
    });
  });

  describe('remainingCount', () => {
    it('resta las que ya ocurrieron sin bajar del mínimo del backend', () => {
      expect(remainingCount(10, 3)).toBe(7);
      expect(remainingCount(10, 9)).toBe(2);
    });
  });

  describe('describeRecurrence', () => {
    const describe$ = (r: RecurrenceRequest, start: Date) => describeRecurrence(r, start, t, 'es-ES');

    it('mensual el primer lunes, sin fin', () => {
      // 7 de diciembre de 2026: primer lunes.
      expect(describe$(rule({ frequency: 'MONTHLY', monthlyBy: 'WEEKDAY_POSITION' }), new Date(2026, 11, 7)))
        .toBe('Cada mes el primer lunes, sin fin');
    });

    it('mensual el día 1 y el último viernes', () => {
      expect(describe$(rule({ frequency: 'MONTHLY', monthlyBy: 'DAY_OF_MONTH', endType: 'COUNT', count: 12 }), new Date(2027, 0, 1)))
        .toBe('Cada mes el día 1, 12 veces');
      expect(describe$(rule({ frequency: 'MONTHLY', monthlyBy: 'LAST_WEEKDAY' }), new Date(2026, 11, 25)))
        .toBe('Cada mes el último viernes, sin fin');
    });

    it('diaria con intervalo', () => {
      expect(describe$(rule({ frequency: 'DAILY', interval: 1 }), new Date(2026, 11, 1))).toBe('Cada día, sin fin');
      expect(describe$(rule({ frequency: 'DAILY', interval: 2 }), new Date(2026, 11, 1))).toBe('Cada 2 días, sin fin');
    });

    it('semanal con varios días, laborables y hasta una fecha', () => {
      const monday = new Date(2026, 11, 7);
      expect(describe$(rule({ byDays: ['WEDNESDAY'] }), monday)).toBe('Cada semana el lunes y miércoles, sin fin');
      expect(describe$(rule({ byDays: ['TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'] }), monday))
        .toBe('Cada día laborable (lunes a viernes), sin fin');
      expect(describe$(rule({ interval: 2, endType: 'UNTIL', until: '2027-06-30' }), monday))
        .toBe('Cada 2 semanas el lunes, hasta el 30 jun 2027');
    });

    it('anual', () => {
      expect(describe$(rule({ frequency: 'YEARLY', endType: 'COUNT', count: 3 }), new Date(2027, 2, 15)))
        .toBe('Cada año el 15 de marzo, 3 veces');
    });
  });
});
