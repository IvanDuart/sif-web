import { preferOpenDay } from './quick-schedule-widget';

describe('día de partida del agendado rápido', () => {
  const days = [
    { iso: '2026-12-05', disabled: true }, // sábado
    { iso: '2026-12-06', disabled: true }, // domingo
    { iso: '2026-12-07', disabled: false },
    { iso: '2026-12-08', disabled: true }, // festivo
    { iso: '2026-12-09', disabled: false },
  ];

  it('si hoy cierra, propone el próximo día que abre', () => {
    expect(preferOpenDay(days, '2026-12-05')).toBe('2026-12-07');
  });

  it('si el día elegido abre, lo respeta', () => {
    expect(preferOpenDay(days, '2026-12-09')).toBe('2026-12-09');
  });

  it('si no abre ningún día de la semana, deja el elegido', () => {
    const closed = days.map((day) => ({ ...day, disabled: true }));
    expect(preferOpenDay(closed, '2026-12-05')).toBe('2026-12-05');
  });
});
