import { toRequestQuestion } from './form-builder.page';

describe('toRequestQuestion · noFutureDates', () => {
  it('lo envía en una pregunta de fecha que lo tiene activo', () => {
    const request = toRequestQuestion({ id: 'nacimiento', label: 'Fecha de nacimiento', type: 'DATE', noFutureDates: true });
    expect(request.noFutureDates).toBeTrue();
  });

  it('no lo envía si está apagado ni en otros tipos', () => {
    expect(toRequestQuestion({ id: 'a', label: 'A', type: 'DATE', noFutureDates: false }).noFutureDates).toBeUndefined();
    expect(toRequestQuestion({ id: 'b', label: 'B', type: 'SHORT_TEXT', noFutureDates: true }).noFutureDates).toBeUndefined();
  });
});
