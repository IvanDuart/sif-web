import { DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type { FillSurface } from '../mascot/fill/descriptor';
import { MascotFillService } from '../mascot/fill/mascot-fill.service';
import { GONE_SETTLE_MS, HandsOnService, type HandsOnLine } from './hands-on.service';
import { QuestionService } from './question.service';
import { RowMarksService } from './row-marks.service';

const LINES: Record<HandsOnLine, string> = {
  hands_on_saved: 'Guardado',
  hands_on_discarded: 'Descartado',
  hands_on_let_go: 'Te lo dejo',
};

describe('HandsOnService', () => {
  let handsOn: HandsOnService;
  let fill: MascotFillService;
  /** Lo último que dijo Nuti. */
  let said: string | null;
  let questions: QuestionService;
  let host: HTMLElement;
  let unregister: () => void;
  let working: boolean;
  let stop: jasmine.Spy;

  const SURFACE: FillSurface = { id: 'measurement', tools: [], fields: [{ key: 'weightKg', kind: 'number', from: [] }] };

  /** Monta el formulario en un diálogo, con su Guardar y su Cancelar. */
  const mount = () => {
    host.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="t" style="width:300px;height:300px">
        <h2 id="t">Nueva medición</h2>
        <input formcontrolname="weightKg">
        <button data-mascot-submit="measurement">Guardar</button>
        <button id="cancel">Cancelar</button>
      </div>`;
    let destroy = () => undefined as void;
    const destroyRef = { onDestroy: (callback: () => void) => ((destroy = callback), () => undefined) } as unknown as DestroyRef;
    fill.register(SURFACE, { get: () => '', set: () => undefined }, destroyRef);
    unregister = () => destroy();
  };

  const click = (selector: string) => host.querySelector<HTMLElement>(selector)!.click();

  /** Cierra el diálogo y deja pasar el rato en que podría volver a montarse. */
  const close = () => {
    host.innerHTML = '';
    unregister();
    jasmine.clock().tick(GONE_SETTLE_MS + 10);
  };

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 11, 20, 10));

    handsOn = TestBed.inject(HandsOnService);
    fill = TestBed.inject(MascotFillService);
    questions = TestBed.inject(QuestionService);
    // En las pruebas ningún evento es `isTrusted`: todos cuentan como de la persona.
    handsOn.trusted = () => true;
    working = false;
    stop = jasmine.createSpy('stop');
    said = null;
    handsOn.connect({ working: () => working, stop, say: (line, form) => (said = `${LINES[line]}: ${form}`) });
  });

  afterEach(() => {
    jasmine.clock().uninstall();
    host.remove();
  });

  it('la persona guarda a mano lo que rellenó Nuti: lo celebra y el modelo se entera', () => {
    mount();
    handsOn.markWorked(SURFACE);

    click('[data-mascot-submit]');
    handsOn.noticeWrite(true);

    expect(handsOn.last()?.kind).toBe('saved');
    expect(handsOn.last()?.form).toBe('Nueva medición');
    expect(said).toBe('Guardado: Nueva medición');
    expect(handsOn.context()?.['did']).toBe('guardó a mano');
    // Ya está guardado: no queda nada de Nuti en él.
    expect(handsOn.isWorked('measurement')).toBeFalse();
  });

  it('lo que sale de ese Guardar lleva su marca en el listado', () => {
    mount();
    handsOn.markWorked(SURFACE);
    click('[data-mascot-submit]');
    handsOn.noticeWrite(true, { method: 'POST', url: '/api/m', response: { id: '123' } });
    expect(TestBed.inject(RowMarksService).byId().get('123')).toBe('new');
  });

  it('una escritura que no es de un Guardar de Nuti no marca nada', () => {
    mount();
    handsOn.noticeWrite(true, { method: 'POST', url: '/api/m', response: { id: '123' } });
    expect(TestBed.inject(RowMarksService).byId().size).toBe(0);
  });

  it('un Guardar que el servidor rechaza no cuenta como guardado', () => {
    mount();
    handsOn.markWorked(SURFACE);
    click('[data-mascot-submit]');
    handsOn.noticeWrite(false);
    expect(handsOn.last()).toBeNull();
    expect(handsOn.isWorked('measurement')).toBeTrue();
  });

  it('cerrarlo sin guardar se nota y se cuenta al modelo', () => {
    mount();
    handsOn.markWorked(SURFACE);
    click('#cancel');
    close();

    expect(handsOn.last()?.kind).toBe('discarded');
    expect(said).toBe('Descartado: Nueva medición');
    expect(handsOn.context()?.['did']).toBe('cerró sin guardar');
  });

  it('cerrarlo mientras Nuti todavía trabaja en él le hace soltar la tarea', () => {
    mount();
    handsOn.markWorked(SURFACE);
    working = true;
    click('#cancel');

    expect(stop).toHaveBeenCalledTimes(1);
    expect(said).toBe('Te lo dejo: Nueva medición');
    close();
    // Ya lo dijo al empezar a cerrar: no lo repite al desaparecer.
    expect(stop).toHaveBeenCalledTimes(1);
    expect(said).toBe('Te lo dejo: Nueva medición');
  });

  it('si desaparece sin que la persona haga nada (navegó Nuti), no dice nada', () => {
    mount();
    handsOn.markWorked(SURFACE);
    jasmine.clock().tick(5000);
    close();
    expect(handsOn.last()).toBeNull();
    expect(said).toBeNull();
  });

  it('un formulario que se vuelve a montar al momento no se ha cerrado', () => {
    mount();
    handsOn.markWorked(SURFACE);
    click('#cancel');
    unregister();
    mount();
    jasmine.clock().tick(GONE_SETTLE_MS + 10);
    expect(handsOn.last()).toBeNull();
  });

  it('con «revísalo y guárdalo» esperando, cerrarlo retira la pregunta', async () => {
    mount();
    handsOn.markWorked(SURFACE);
    const pending = questions.ask({ kind: 'ask', text: 'Revísalo y guárdalo' });
    click('#cancel');
    close();

    expect(await pending).toEqual({ ok: false, reason: 'gone' });
    // `ask_user` ya se lo cuenta al modelo: no se arrastra al turno siguiente,
    // donde se leía como «no lo vuelvas a rellenar» aunque se lo pidieran.
    expect(handsOn.last()).toBeNull();
    expect(handsOn.context()).toBeUndefined();
  });

  it('lo que la persona hizo deja de ser noticia pasado un rato', () => {
    mount();
    handsOn.markWorked(SURFACE);
    click('[data-mascot-submit]');
    handsOn.noticeWrite(true);
    jasmine.clock().tick(11 * 60_000);
    expect(handsOn.context()).toBeUndefined();
  });

  it('lo que no tocó Nuti no le importa', () => {
    mount();
    click('[data-mascot-submit]');
    handsOn.noticeWrite(true);
    click('#cancel');
    close();
    expect(handsOn.last()).toBeNull();
  });
});
