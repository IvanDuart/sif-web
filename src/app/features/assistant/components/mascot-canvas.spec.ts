import { Component, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';

import { normalizeCanvas, type NutiCanvas } from '../copilot/canvas';
import { MascotCanvas, canvasSpans } from './mascot-canvas';

@Component({
  standalone: true,
  imports: [MascotCanvas],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: '<app-mascot-canvas [canvas]="canvas" />',
})
class HostComponent {
  canvas!: NutiCanvas;
}

describe('MascotCanvas', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HTMLElement;

  function show(raw: unknown): void {
    fixture.componentInstance.canvas = normalizeCanvas(raw)!;
    fixture.detectChanges();
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [
        HostComponent,
        TranslocoTestingModule.forRoot({
          langs: {
            es: { assistant: { canvas_computed: 'Calculado por Nuti', canvas_unavailable: 'Sin datos', canvas_label: 'Gráfica' } },
          },
          translocoConfig: { availableLangs: ['es'], defaultLang: 'es' },
        }),
      ],
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.nativeElement;
  });

  it('pinta cada bloque en su sitio de la rejilla', () => {
    show({
      title: 'Peso de Ana',
      blocks: [
        { type: 'kpi', size: 'small', title: 'Peso actual', unit: 'kg', values: [71] },
        { type: 'line', size: 'wide', title: 'Peso', labels: ['2026-09-01', '2026-10-01'], values: [73, 71], source: 'Mediciones' },
      ],
    });
    expect(host.querySelector('figcaption')?.textContent).toContain('Peso de Ana');
    expect(host.querySelector('.block--small .kpi__value')?.textContent).toContain('71');
    expect(host.querySelector('.block--wide canvas[role=img]')?.getAttribute('aria-label')).toContain('Peso');
    expect(host.querySelector('.block--wide .block__foot')?.textContent).toContain('Mediciones');
  });

  it('una tabla va con la tabla de Taiga', () => {
    show({ blocks: [{ type: 'table', columns: ['Mes', 'Ingresos'], rows: [['nov', '1100']] }] });
    expect(host.querySelectorAll('table[tuiTable] th').length).toBe(2);
    expect(host.querySelector('td')?.textContent).toContain('nov');
  });

  it('dice de dónde salen los números: calculados por Nuti, o sin datos', () => {
    show({
      blocks: [
        { type: 'donut', labels: ['Hecho', 'Saltado'], values: [8, 2], computed: true },
        { type: 'bars', title: 'Adherencia', unavailable: true },
      ],
    });
    const [donut, bars] = Array.from(host.querySelectorAll('.block'));
    expect(donut.textContent).toContain('Calculado por Nuti');
    expect(bars.textContent).toContain('Sin datos');
    expect(bars.querySelector('canvas')).toBeNull();
  });
});

describe('canvasSpans', () => {
  it('el último de cada fila se estira hasta el borde', () => {
    expect(canvasSpans(['wide'])).toEqual([6]);
    expect(canvasSpans(['small', 'small', 'small'])).toEqual([2, 2, 2]);
    expect(canvasSpans(['small', 'wide', 'wide', 'small'])).toEqual([2, 4, 4, 2]);
    expect(canvasSpans(['wide', 'wide'])).toEqual([6, 6]);
    expect(canvasSpans(['small', 'full', 'small'])).toEqual([6, 6, 6]);
  });
});
