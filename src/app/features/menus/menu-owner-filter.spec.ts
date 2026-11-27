import { menuOwnerFilter } from './menus-list.page';

describe('menuOwnerFilter', () => {
  it('el staff ve los menús de todo el centro', () => {
    expect(menuOwnerFilter('STAFF', 'u-nutri')).toBeUndefined();
  });

  it('sin membresía conocida no filtra por propietario', () => {
    expect(menuOwnerFilter(undefined, 'u1')).toBeUndefined();
  });

  it('el paciente solo ve los suyos', () => {
    expect(menuOwnerFilter('PATIENT', 'u-paciente')).toBe('u-paciente');
  });

  it('el paciente sin id todavía no carga nada', () => {
    expect(menuOwnerFilter('PATIENT', undefined)).toBeNull();
  });
});
