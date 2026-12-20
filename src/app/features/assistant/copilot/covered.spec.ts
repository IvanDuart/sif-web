import type { FillSurface } from '../mascot/fill/descriptor';
import { PAGE, coveredResult, coveringModal, coveringTrigger, openModals, placeOf } from './covered';

describe('covered', () => {
  let host: HTMLElement;

  const SURFACE: FillSurface = {
    id: 'measurement',
    tools: [],
    fields: [
      { key: 'weightKg', kind: 'number', from: [] },
      { key: 'waistCm', kind: 'number', from: [] },
      { key: 'date', kind: 'text', from: [] },
    ],
  };

  const modal = (inner: string, title = 'Nueva cita') =>
    `<div role="dialog" aria-modal="true" aria-labelledby="t1" style="width:200px;height:200px">
       <h2 id="t1">${title}</h2>${inner}
     </div>`;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => host.remove());

  it('un formulario de la página sin nada encima está a la vista', () => {
    host.innerHTML = '<input formcontrolname="weightKg"><input formcontrolname="waistCm">';
    expect(coveringModal(SURFACE, host)).toBeNull();
  });

  it('con un modal abierto encima, el formulario de la página está tapado', () => {
    host.innerHTML = `<input formcontrolname="weightKg"><input formcontrolname="waistCm">${modal('<input formcontrolname="notes">')}`;
    expect(coveringModal(SURFACE, host)).toEqual({ title: 'Nueva cita', unsaved: false });
  });

  it('el formulario que vive dentro del modal de arriba no está tapado', () => {
    host.innerHTML = modal('<input formcontrolname="weightKg"><input formcontrolname="waistCm">', 'Nueva medición');
    expect(coveringModal(SURFACE, host)).toBeNull();
  });

  it('un campo suelto que se llama igual en el modal no engaña: votan todos los campos', () => {
    // `date` está en los dos sitios; peso y cintura sólo en la página.
    host.innerHTML = `
      <input formcontrolname="weightKg"><input formcontrolname="waistCm"><input formcontrolname="date">
      ${modal('<input formcontrolname="date">')}`;
    expect(placeOf(SURFACE, host)).toBe(PAGE);
    expect(coveringModal(SURFACE, host)).not.toBeNull();
  });

  it('un desplegable abierto (role=dialog sin aria-modal) no tapa nada', () => {
    host.innerHTML = `<input formcontrolname="weightKg">
      <div role="dialog" style="width:100px;height:100px">opciones</div>`;
    expect(openModals(host)).toEqual([]);
    expect(coveringModal(SURFACE, host)).toBeNull();
  });

  it('el armario de la mascota es modal, pero no tapa ningún formulario', () => {
    host.innerHTML = `<input formcontrolname="weightKg">
      <app-mascot-wardrobe><div role="dialog" aria-modal="true" style="width:100px;height:100px"></div></app-mascot-wardrobe>`;
    expect(coveringModal(SURFACE, host)).toBeNull();
  });

  it('sabe si el modal de encima tiene cambios sin guardar', () => {
    host.innerHTML = `<input formcontrolname="weightKg">${modal('<form class="ng-dirty"><input></form>')}`;
    expect(coveringModal(SURFACE, host)?.unsaved).toBeTrue();
  });

  it('sin ningún campo en pantalla no acusa a nadie de estar tapado', () => {
    host.innerHTML = modal('<input formcontrolname="notes">');
    expect(coveringModal(SURFACE, host)).toBeNull();
  });

  it('el botón que abre un formulario, detrás de un modal, también está tapado', () => {
    host.innerHTML = `<button data-open>Nueva medición</button>${modal('')}`;
    expect(coveringTrigger('[data-open]', host)?.title).toBe('Nueva cita');

    host.innerHTML = modal('<button data-open>Nueva medición</button>');
    expect(coveringTrigger('[data-open]', host)).toBeNull();
  });

  it('la respuesta dice qué lo tapa y que no se escribió nada', () => {
    const result = coveredResult({ title: 'Nueva cita', unsaved: true });
    expect(result.ok).toBeFalse();
    expect(result.reason).toBe('covered_by_dialog');
    expect(result['dialog']).toBe('Nueva cita');
    expect(String(result['note'])).toContain('sin guardar');
  });
});
