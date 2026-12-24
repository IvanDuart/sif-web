import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { MascotRichText } from './mascot-rich-text';
import { parseRichText } from './rich-text.parse';

describe('parseRichText', () => {
  it('marca en negrita lo que va entre dobles asteriscos', () => {
    expect(parseRichText('Tu próximo paciente es **Marge Simpson**, mañana')).toEqual([
      [
        { text: 'Tu próximo paciente es ', bold: false, italic: false, code: false },
        { text: 'Marge Simpson', bold: true, italic: false, code: false },
        { text: ', mañana', bold: false, italic: false, code: false },
      ],
    ]);
  });

  it('acepta guiones bajos dobles, cursiva y código', () => {
    const [line] = parseRichText('__Dieta__ con *fruta* y `kcal`');
    expect(line.map((s) => [s.text, s.bold, s.italic, s.code])).toEqual([
      ['Dieta', true, false, false],
      [' con ', false, false, false],
      ['fruta', false, true, false],
      [' y ', false, false, false],
      ['kcal', false, false, true],
    ]);
  });

  it('anida cursiva dentro de negrita', () => {
    expect(parseRichText('**muy *urgente***')[0]).toEqual([
      { text: 'muy ', bold: true, italic: false, code: false },
      { text: 'urgente', bold: true, italic: true, code: false },
    ]);
  });

  it('no toca los guiones bajos sueltos de identificadores', () => {
    expect(parseRichText('permiso MANAGE_MENU y user_id')[0]).toEqual([
      { text: 'permiso MANAGE_MENU y user_id', bold: false, italic: false, code: false },
    ]);
  });

  it('deja intactos los asteriscos sin pareja', () => {
    expect(parseRichText('2 ** 3 y *suelto')[0]).toEqual([
      { text: '2 ** 3 y *suelto', bold: false, italic: false, code: false },
    ]);
  });

  it('separa el texto por líneas', () => {
    expect(parseRichText('Hola\n**Adiós**').length).toBe(2);
  });

  it('reconoce los enlaces a rutas de la aplicación y a webs', () => {
    const [line] = parseRichText('Mira [la ficha de **Ana**](/users/u-1?tab=measurements) o [la guía](https://sif.app/ayuda)');
    expect(line.map((s) => [s.text, s.bold, s.href ?? null])).toEqual([
      ['Mira ', false, null],
      ['la ficha de ', false, '/users/u-1?tab=measurements'],
      ['Ana', true, '/users/u-1?tab=measurements'],
      [' o ', false, null],
      ['la guía', false, 'https://sif.app/ayuda'],
    ]);
  });

  it('un enlace que no es seguro se queda en su texto', () => {
    for (const href of ['javascript:void0', '//otro.sitio/x', 'data:text/html,hola', '/\\otro.sitio']) {
      const [line] = parseRichText(`[pulsa](${href})`);
      expect(line).toEqual([{ text: 'pulsa', bold: false, italic: false, code: false }]);
    }
    // Con paréntesis dentro ni siquiera es un enlace: se ve tal cual, sin href.
    expect(parseRichText('[pulsa](javascript:alert(1))')[0].some((segment) => segment.href)).toBeFalse();
  });

  it('devuelve vacío sin texto', () => {
    expect(parseRichText(null)).toEqual([]);
    expect(parseRichText('')).toEqual([]);
  });
});

@Component({
  standalone: true,
  imports: [MascotRichText],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<app-mascot-rich-text [text]="value" />',
})
class HostComponent {
  value = '';
}

describe('MascotRichText', () => {
  let fixture: ComponentFixture<HostComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [HostComponent], providers: [provideRouter([])] }).compileComponents();
    fixture = TestBed.createComponent(HostComponent);
  });

  it('pinta <strong> y no deja asteriscos a la vista', () => {
    fixture.componentInstance.value = 'cita de **Seguimiento** mañana';
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('strong')?.textContent).toBe('Seguimiento');
    expect(host.textContent).toBe('cita de Seguimiento mañana');
    expect(host.textContent).not.toContain('**');
  });

  it('escapa el marcado que venga en el texto', () => {
    fixture.componentInstance.value = '<img src=x onerror="alert(1)"> **ojo**';
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('<img src=x');
  });

  it('separa las líneas con <br>', () => {
    fixture.componentInstance.value = 'uno\ndos';
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).querySelectorAll('br').length).toBe(1);
  });
  it('un enlace de la aplicación navega por el router, sin recargar', () => {
    const router = TestBed.inject(Router);
    const go = spyOn(router, 'navigateByUrl').and.resolveTo(true);
    fixture.componentInstance.value = 'Abre [su ficha](/users/u-1)';
    fixture.detectChanges();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a')!;
    expect(link.getAttribute('href')).toBe('/users/u-1');
    expect(link.getAttribute('target')).toBeNull();
    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(click);
    expect(go).toHaveBeenCalledWith('/users/u-1');
    expect(click.defaultPrevented).toBeTrue();
  });

  it('con Ctrl el enlace hace lo de siempre', () => {
    const go = spyOn(TestBed.inject(Router), 'navigateByUrl');
    fixture.componentInstance.value = '[su ficha](/users/u-1)';
    fixture.detectChanges();

    const click = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    // Que el navegador de pruebas no abra nada de verdad.
    const link = (fixture.nativeElement as HTMLElement).querySelector('a')!;
    link.addEventListener('click', (event) => event.preventDefault());
    link.dispatchEvent(click);
    expect(go).not.toHaveBeenCalled();
  });

  it('un enlace de fuera se abre en otra pestaña', () => {
    fixture.componentInstance.value = '[la guía](https://sif.app/ayuda)';
    fixture.detectChanges();

    const link = (fixture.nativeElement as HTMLElement).querySelector('a')!;
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
  });
});
