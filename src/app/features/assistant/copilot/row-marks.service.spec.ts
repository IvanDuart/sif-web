import { Component, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';

import { MascotRowMark } from '../components/mascot-row-mark';
import { ROW_MARK_MS, RowMarksService, writtenId } from './row-marks.service';

const ID = '8f3c2a10-1b2c-4d5e-9f00-123456789abc';

describe('writtenId', () => {
  it('al crear, el id lo trae la respuesta', () => {
    expect(writtenId({ method: 'POST', url: '/api/tenant/t/holidays', response: { id: ID } })).toBe(ID);
  });

  it('al cambiar, el id va en la ruta', () => {
    expect(writtenId({ method: 'PUT', url: `/api/tenant/t/appointment-types/${ID}?x=1`, response: null })).toBe(ID);
  });

  it('al cambiar sin id en la ruta, vale el de la respuesta', () => {
    expect(writtenId({ method: 'PATCH', url: '/api/tenant/t/profile', response: { id: 42 } })).toBe('42');
  });

  it('un borrado no deja fila, y lo que no parece un id no cuenta', () => {
    expect(writtenId({ method: 'DELETE', url: `/api/x/${ID}`, response: null })).toBeNull();
    expect(writtenId({ method: 'POST', url: '/api/x', response: { id: 'hola' } })).toBeNull();
    expect(writtenId({ method: 'POST', url: '/api/x', response: null })).toBeNull();
  });
});

describe('RowMarksService', () => {
  let marks: RowMarksService;

  beforeEach(() => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 11, 20, 10));
    marks = TestBed.inject(RowMarksService);
  });

  afterEach(() => jasmine.clock().uninstall());

  it('crear marca «nuevo» y cambiar, «modificado»', () => {
    marks.noticeSaved({ method: 'POST', url: '/api/x', response: { id: ID } });
    marks.noticeSaved({ method: 'PUT', url: '/api/x/77', response: null });
    expect(marks.byId().get(ID)).toBe('new');
    expect(marks.byId().get('77')).toBe('changed');
  });

  it('lo recién creado sigue siendo nuevo aunque se retoque', () => {
    marks.mark(ID, 'new');
    marks.mark(ID, 'changed');
    expect(marks.byId().get(ID)).toBe('new');
  });

  it('la marca se va sola pasado un rato', () => {
    marks.mark(ID, 'new');
    jasmine.clock().tick(ROW_MARK_MS + 100);
    expect(marks.byId().has(ID)).toBeFalse();
  });
});

@Component({
  standalone: true,
  imports: [MascotRowMark],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<app-mascot-row-mark [id]="id" />',
})
class HostComponent {
  id = ID;
}

describe('MascotRowMark', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        HostComponent,
        TranslocoTestingModule.forRoot({
          langs: { es: { assistant: { row_mark_new: 'Nuevo', row_mark_changed: 'Modificado' } } },
          translocoConfig: { availableLangs: ['es'], defaultLang: 'es' },
        }),
      ],
    });
  });

  it('no pinta nada sin marca, y la píldora cuando la hay', () => {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('[data-mascot-row-mark]')).toBeNull();

    TestBed.inject(RowMarksService).mark(ID, 'changed');
    fixture.detectChanges();
    expect(host.querySelector('[data-mascot-row-mark]')?.textContent?.trim()).toBe('Modificado');
  });
});
