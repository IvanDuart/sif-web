import { patientMenuName } from './menu-name';

describe('patientMenuName', () => {
  it('quita el sufijo «- Copia» de las plantillas', () => {
    expect(patientMenuName('Dieta Ensalada de langostinos - Copia')).toBe('Dieta Ensalada de langostinos');
  });

  it('quita sufijos acumulados y variantes', () => {
    expect(patientMenuName('Plan verano - Copia - Copia')).toBe('Plan verano');
    expect(patientMenuName('Plan verano (copia 2)')).toBe('Plan verano');
    expect(patientMenuName('Summer plan – Copy')).toBe('Summer plan');
  });

  it('respeta nombres que solo contienen la palabra', () => {
    expect(patientMenuName('Copia de seguridad')).toBe('Copia de seguridad');
    expect(patientMenuName('Plan Copiapó')).toBe('Plan Copiapó');
  });

  it('tolera nulos', () => {
    expect(patientMenuName(null)).toBe('');
    expect(patientMenuName(undefined)).toBe('');
  });
});
