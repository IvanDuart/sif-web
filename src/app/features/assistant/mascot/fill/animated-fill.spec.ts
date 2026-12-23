import { TestBed } from '@angular/core/testing';

import {
  DEFAULT_FILL_TIMING,
  STILL_TIMING,
  WRITTEN_ATTR,
  fieldLabel,
  findAnchor,
  playFill,
  playOpen,
  stepTimingFor,
  typeChange,
  type FillTiming,
} from './animated-fill';
import {
  matchPreview,
  type FieldAccess,
  type FillField,
  type FillList,
  type FillOpener,
  type FillSurface,
} from './descriptor';
import { MascotFillService } from './mascot-fill.service';

/** Un formulario de mentira en el DOM, con los mismos ganchos que los de verdad. */
function mount(html: string): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.appendChild(host);
  return host;
}

/** Un `FieldAccess` sobre un objeto, que apunta cada escritura. */
function recorder(initial: Record<string, unknown> = {}) {
  const values = { ...initial };
  const steps: string[] = [];
  const access: FieldAccess = {
    get: (key) => values[key],
    set: (key, value, options) => {
      values[key] = value;
      if (options?.silent) steps.push(String(value));
    },
  };
  return { access, values, steps };
}

const field = (key: string, extra: Partial<FillField> = {}): FillField => ({
  key,
  kind: 'text',
  from: [key],
  ...extra,
});

describe('relleno animado de la mascota', () => {
  let host: HTMLElement;
  let fill: MascotFillService;

  beforeEach(() => {
    fill = TestBed.inject(MascotFillService);
    host = mount('');
  });

  afterEach(() => host.remove());

  describe('encontrar el campo', () => {
    it('lo encuentra por su formControlName, sin marcar nada en la plantilla', () => {
      host.innerHTML = '<input formcontrolname="weightKg" />';
      expect(findAnchor('measurement', field('weightKg'))).toBe(host.querySelector('input')!);
    });

    it('lo encuentra por su data-mascot-field cuando el formulario no es reactivo', () => {
      host.innerHTML = '<textarea data-mascot-field="patient-profile.diabetesNotes"></textarea>';
      expect(findAnchor('patient-profile', field('diabetesNotes'))).toBe(host.querySelector('textarea')!);
    });

    it('no confunde dos formularios que llaman igual a un campo', () => {
      host.innerHTML = '<input data-mascot-field="otro.notes" />';
      expect(findAnchor('measurement', field('notes'))).toBeNull();
    });

    it('nombra el campo por el texto de su etiqueta encima, sin lo que hay dentro del campo', () => {
      host.innerHTML = `
        <label tuiLabel for="weight">
          <span>Peso (kg)</span>
          <tui-textfield><input id="weight" formcontrolname="weightKg" /><span>kg</span></tui-textfield>
        </label>`;
      expect(fieldLabel(host.querySelector('input'), field('weightKg'))).toBe('Peso (kg)');
    });
  });

  describe('escribir como una persona', () => {
    it('conserva lo que el texto viejo y el nuevo comparten', async () => {
      const { access, steps } = recorder({ notes: 'Control de peso' });
      await typeChange(
        field('notes'),
        access,
        'Control de peso',
        'Control de grasa',
        { ...STILL_TIMING, tickMs: 1, typeBudgetMs: 10_000 },
        fill,
      );

      // "Control de " y "a" no se vuelven a teclear: ningún paso los pierde.
      expect(steps.length).toBeGreaterThan(1);
      for (const step of steps) expect(step.startsWith('Control de ')).withContext(step).toBeTrue();
    });

    it('escribe los pasos intermedios en el control, no sólo en el modelo', async () => {
      // El regresivo del 2026-11-13: por `access.set(..., { silent: true })`, un
      // diálogo con `bindingAccess` sobre una propiedad plana y `[(ngModel)]` no
      // repintaba hasta el final y el texto aparecía de golpe. Un `input` sobre
      // el propio control lo escuchan igual `ngModel` y `formControlName`.
      host.innerHTML = '<textarea data-mascot-field="measurement.notes"></textarea>';
      const control = host.querySelector('textarea')!;
      const vistos: string[] = [];
      control.addEventListener('input', () => vistos.push(control.value));
      const { access } = recorder({ notes: '' });

      await typeChange(
        field('notes'),
        access,
        '',
        'Control de grasa',
        { ...STILL_TIMING, tickMs: 1, typeBudgetMs: 10_000 },
        fill,
        control,
      );

      expect(vistos.length).toBeGreaterThan(1);
      expect(vistos.at(-1)).toBe('Control de grasa');
    });

    it('teclea a trozos para no pasarse del presupuesto', async () => {
      const { access, steps } = recorder({ notes: '' });
      const long = 'x'.repeat(400);
      await typeChange(field('notes'), access, '', long, { ...STILL_TIMING, tickMs: 10, typeBudgetMs: 100 }, fill);

      expect(steps.length).toBeLessThanOrEqual(10);
      expect(steps.at(-1)).toBe(long);
    });
  });

  describe('combo de velocidad en un relleno largo', () => {
    const base = DEFAULT_FILL_TIMING;
    /** Lo que ocupa un campo en el viaje (no cuenta el tecleo). */
    const perStep = (timing: FillTiming) => timing.hopMs + timing.clickMs + timing.pauseMs;
    const total = (steps: number) =>
      Array.from({ length: steps }, (_, index) => perStep(stepTimingFor(base, index, steps))).reduce(
        (sum, ms) => sum + ms,
        0,
      );

    it('no toca un formulario de cuatro campos o menos', () => {
      for (let steps = 1; steps <= 4; steps += 1) {
        for (let index = 0; index < steps; index += 1) {
          expect(stepTimingFor(base, index, steps)).withContext(`${index}/${steps}`).toBe(base);
        }
      }
    });

    it('se apaga con `adaptive` en false, por largo que sea el formulario', () => {
      expect(stepTimingFor(base, 9, 18, false)).toBe(base);
    });

    it('va a ritmo normal los tres primeros campos de una antropometría', () => {
      for (const index of [0, 1, 2]) {
        expect(stepTimingFor(base, index, 10)).withContext(`campo ${index}`).toBe(base);
      }
    });

    it('acelera a 0.55x del cuarto al séptimo y a 0.35x del octavo en adelante', () => {
      const medio = { ...base, hopMs: 248, clickMs: 99, pauseMs: 143 };
      const rapido = { ...base, hopMs: 158, clickMs: 63, pauseMs: 91 };

      for (const index of [3, 4, 5, 6]) {
        expect(stepTimingFor(base, index, 10)).withContext(`campo ${index}`).toEqual(medio);
      }
      for (const index of [7, 8, 9]) {
        expect(stepTimingFor(base, index, 10)).withContext(`campo ${index}`).toEqual(rapido);
      }
    });

    it('deja el tecleo y el asentamiento como estaban: lo que se acorta es el viaje', () => {
      const rapido = stepTimingFor(base, 9, 10);
      expect(rapido.tickMs).toBe(base.tickMs);
      expect(rapido.typeBudgetMs).toBe(base.typeBudgetMs);
      expect(rapido.settleMs).toBe(base.settleMs);
    });

    it('acorta una antropometría de 18 campos de 16 s a poco más de 8 s', () => {
      // Los factores acordados dan 3 campos a 1x, 4 a 0.55x y 11 a 0.35x:
      // 9.05 campos de 18, es decir el 50.3 % del tiempo. Un formulario de 10
      // campos se queda en el 62.5 %. Esos factores no llegan a «menos de la
      // mitad» ni con 18 campos, así que aquí se comprueba lo que de verdad
      // pasa y no un número que la aritmética no da.
      expect(total(18)).toBeLessThan(18 * perStep(base) * 0.51);
      expect(18 * perStep(base) - total(18)).toBeGreaterThan(7_500);
      expect(total(10)).toBeLessThan(10 * perStep(base) * 0.65);
      expect(total(10)).toBeLessThan(10 * perStep(base));
    });

    it('usa el combo cuando el llamador no fija un `timing`', async () => {
      const keys = Array.from({ length: 10 }, (_, index) => `f${index}`);
      host.innerHTML = keys.map((key) => `<input formcontrolname="${key}" />`).join('');
      const surface: FillSurface = {
        id: 'long',
        tools: ['long_tool'],
        fields: keys.map((key) => field(key)),
      };
      const { access, values } = recorder();
      const fast: FillTiming = { hopMs: 4, clickMs: 2, pauseMs: 2, tickMs: 0, typeBudgetMs: 0, settleMs: 0 };

      const report = await playFill(
        surface,
        access,
        keys.map((key) => ({ field: field(key), raw: 'x' })),
        fill,
        fast,
        undefined,
        true,
      );

      expect(report.written).toEqual(keys);
      expect(values).toEqual(Object.fromEntries(keys.map((key) => [key, 'x'])));
      // El último campo ya vuela: el viaje se queda en el 0.35x de 4 ms.
      expect(fill.hopMs()).toBe(Math.round(fast.hopMs * 0.35));
    });

    it('respeta el ritmo entero de un `timing` explícito si no se pide el combo', async () => {
      const keys = Array.from({ length: 10 }, (_, index) => `g${index}`);
      host.innerHTML = keys.map((key) => `<input formcontrolname="${key}" />`).join('');
      const surface: FillSurface = {
        id: 'flat',
        tools: ['flat_tool'],
        fields: keys.map((key) => field(key)),
      };
      const fast: FillTiming = { hopMs: 4, clickMs: 2, pauseMs: 2, tickMs: 0, typeBudgetMs: 0, settleMs: 0 };

      await playFill(
        surface,
        recorder().access,
        keys.map((key) => ({ field: field(key), raw: 'x' })),
        fill,
        fast,
      );

      expect(fill.hopMs()).toBe(fast.hopMs);
    });
  });

  describe('recorrer el formulario', () => {
    const surface: FillSurface = {
      id: 'demo',
      tools: ['demo_tool'],
      fields: [field('one'), field('two')],
    };

    it('escribe cada campo y marca lo que ha puesto', async () => {
      host.innerHTML = '<input formcontrolname="one" /><input formcontrolname="two" />';
      const { access, values } = recorder();

      const report = await playFill(
        surface,
        access,
        [
          { field: surface.fields[0], raw: 'uno' },
          { field: surface.fields[1], raw: 'dos' },
        ],
        fill,
        STILL_TIMING,
      );

      expect(report.written).toEqual(['one', 'two']);
      expect(values).toEqual({ one: 'uno', two: 'dos' });
      expect(host.querySelectorAll(`[${WRITTEN_ATTR}]`).length).toBe(2);
    });

    it('cuenta como no escrito el campo que no está en pantalla', async () => {
      host.innerHTML = '<input formcontrolname="one" />';
      const { access, values } = recorder();

      const report = await playFill(
        surface,
        access,
        [
          { field: surface.fields[0], raw: 'uno' },
          { field: surface.fields[1], raw: 'dos' },
        ],
        fill,
        STILL_TIMING,
      );

      expect(report.written).toEqual(['one']);
      expect(report.missing).toEqual(['two']);
      expect(values['two']).toBeUndefined();
    });

    it('para en seco cuando la persona toma el mando', async () => {
      host.innerHTML = '<input formcontrolname="one" /><input formcontrolname="two" />';
      const { access, values } = recorder();
      fill.requestSkip();

      const report = await playFill(
        surface,
        access,
        [
          { field: surface.fields[0], raw: 'uno' },
          { field: surface.fields[1], raw: 'dos' },
        ],
        fill,
        STILL_TIMING,
      );

      expect(report.written).toEqual([]);
      expect(values).toEqual({});
    });

    it('suelta el campo y se da por terminado al acabar', async () => {
      host.innerHTML = '<input formcontrolname="one" />';
      const { access } = recorder();
      await playFill(surface, access, [{ field: surface.fields[0], raw: 'uno' }], fill, STILL_TIMING);

      expect(fill.filling()).toBeFalse();
      expect(fill.target()).toBeNull();
    });
  });

  describe('casar lo que manda el asistente con el formulario', () => {
    const surface: FillSurface = {
      id: 'demo',
      tools: ['demo_tool'],
      fields: [
        field('weightKg', { from: ['weightKg', 'peso'], parse: (raw) => Number(raw) }),
        field('notes', { from: ['notes', 'notas'] }),
      ],
    };

    it('acepta tanto la clave del formulario como el alias del backend', () => {
      const matched = matchPreview(surface, [
        { field: 'peso', value: '72.5' },
        { field: 'notes', value: 'Todo bien' },
      ]);

      expect(matched.map((item) => item.field.key)).toEqual(['weightKg', 'notes']);
      expect(matched.map((item) => item.raw)).toEqual(['72.5', 'Todo bien']);
    });

    it('ignora lo que no conoce y lo que viene vacío', () => {
      const matched = matchPreview(surface, [
        { field: 'inventado', value: 'x' },
        { field: 'notes', value: '' },
      ]);

      expect(matched).toEqual([]);
    });

    it('los devuelve en el orden del formulario, no en el del backend', () => {
      const matched = matchPreview(surface, [
        { field: 'notas', value: 'Al final' },
        { field: 'peso', value: '80' },
      ]);

      expect(matched.map((item) => item.field.key)).toEqual(['weightKg', 'notes']);
    });
  });

  describe('abrir el formulario que no está en pantalla', () => {
    const opener: FillOpener = {
      id: 'measurement',
      tools: ['create_measurement'],
      screen: 'DASHBOARD',
      trigger: '[data-mascot-open="measurement"]',
    };

    it('va hasta el botón y lo pulsa, como haría una persona', async () => {
      host.innerHTML = '<button data-mascot-open="measurement">Registrar Medición</button>';
      const button = host.querySelector('button')!;
      let pressed = 0;
      button.addEventListener('click', () => (pressed += 1));

      expect(await playOpen(opener, STILL_TIMING, fill)).toBeTrue();
      expect(pressed).toBe(1);
      expect(fill.target()).toBe(button);
    });

    it('no pulsa un botón que no se ve: ahí la acción se queda en la tarjeta', async () => {
      host.innerHTML =
        '<button data-mascot-open="measurement" style="display:none">Registrar</button>';
      let pressed = 0;
      host.querySelector('button')!.addEventListener('click', () => (pressed += 1));

      expect(await playOpen(opener, STILL_TIMING, fill)).toBeFalse();
      expect(pressed).toBe(0);
    });

    it('pulsa el primero que se vea cuando la acción está repetida en la página', async () => {
      host.innerHTML =
        '<button data-mascot-open="measurement" style="display:none">cabecera</button>' +
        '<button data-mascot-open="measurement">tarjeta</button>';
      const pressed: string[] = [];
      for (const b of Array.from(host.querySelectorAll('button'))) {
        b.addEventListener('click', () => pressed.push(b.textContent!));
      }

      await playOpen(opener, STILL_TIMING, fill);
      expect(pressed).toEqual(['tarjeta']);
    });

    it('no abre nada si la persona ya ha pedido parar', async () => {
      host.innerHTML = '<button data-mascot-open="measurement">Registrar</button>';
      let pressed = 0;
      host.querySelector('button')!.addEventListener('click', () => (pressed += 1));
      fill.requestSkip();

      expect(await playOpen(opener, STILL_TIMING, fill)).toBeFalse();
      expect(pressed).toBe(0);
    });
  });

  describe('filas repetibles', () => {
    /** Una lista cuyo botón de añadir mete de verdad una fila en el DOM. */
    function mountList(max?: number): FillList {
      host.innerHTML = '<div id="rows"></div><button data-mascot-add="details">Añadir</button>';
      const rows = host.querySelector('#rows')!;
      const add = host.querySelector('button')!;
      add.addEventListener('click', () => {
        const index = rows.children.length;
        const row = document.createElement('div');
        row.setAttribute('data-mascot-row', `details.${index}`);
        row.innerHTML = '<input formcontrolname="startTime" /><input formcontrolname="endTime" />';
        rows.appendChild(row);
      });
      return {
        key: 'details',
        add: '[data-mascot-add="details"]',
        size: () => rows.children.length,
        max,
        fields: [field('startTime'), field('endTime')],
      };
    }

    const surfaceWith = (list: FillList): FillSurface => ({
      id: 'schedule',
      tools: ['create_schedule'],
      fields: [field('name')],
      lists: [list],
    });

    it('reparte lo que manda el backend en filas, en orden', () => {
      const matched = matchPreview(surfaceWith(mountList()), [
        { field: 'details[1].startTime', value: '16:00' },
        { field: 'details[0].startTime', value: '09:00' },
        { field: 'name', value: 'Invierno' },
      ]);

      expect(matched.map((item) => item.field.key)).toEqual([
        'name',
        'details.0.startTime',
        'details.1.startTime',
      ]);
      expect(matched.map((item) => item.raw)).toEqual(['Invierno', '09:00', '16:00']);
    });

    it('renumera desde 0: un índice suelto es la primera fila', () => {
      const matched = matchPreview(surfaceWith(mountList()), [
        { field: 'details[7].startTime', value: '09:00' },
      ]);

      expect(matched.map((item) => item.field.key)).toEqual(['details.0.startTime']);
      expect(matched[0].grow).toEqual(jasmine.objectContaining({ rows: 1 }));
    });

    it('no crece más allá del tope', () => {
      const matched = matchPreview(surfaceWith(mountList(2)), [
        { field: 'details[0].startTime', value: '09:00' },
        { field: 'details[1].startTime', value: '12:00' },
        { field: 'details[2].startTime', value: '16:00' },
      ]);

      expect(matched.map((item) => item.field.key)).toEqual([
        'details.0.startTime',
        'details.1.startTime',
      ]);
    });

    it('crea las filas que hagan falta antes de escribir en ellas', async () => {
      const list = mountList();
      const surface = surfaceWith(list);
      const { access } = recorder();
      const report = await playFill(
        surface,
        access,
        matchPreview(surface, [
          { field: 'details[0].startTime', value: '09:00' },
          { field: 'details[1].startTime', value: '16:00' },
        ]),
        fill,
        STILL_TIMING,
      );

      expect(list.size()).toBe(2);
      expect(report.written).toEqual(['details.0.startTime', 'details.1.startTime']);
      expect(report.missing).toEqual([]);
    });

    it('escribe cada fila en SU campo, no en el de la primera', async () => {
      const list = mountList();
      const surface = surfaceWith(list);
      const { access, values } = recorder();
      await playFill(
        surface,
        access,
        matchPreview(surface, [
          { field: 'details[0].startTime', value: '09:00' },
          { field: 'details[1].startTime', value: '16:00' },
        ]),
        fill,
        STILL_TIMING,
      );

      expect(values['details.0.startTime']).toBe('09:00');
      expect(values['details.1.startTime']).toBe('16:00');
    });

    it('aprovecha la fila que ya existe en vez de añadir otra', async () => {
      const list = mountList();
      host.querySelector('button')!.click();
      const surface = surfaceWith(list);
      await playFill(
        surface,
        recorder().access,
        matchPreview(surface, [{ field: 'details[0].startTime', value: '09:00' }]),
        fill,
        STILL_TIMING,
      );

      expect(list.size()).toBe(1);
    });

    it('se rinde sin colgarse si el botón de añadir no añade', async () => {
      host.innerHTML = '<button data-mascot-add="details">Añadir</button>';
      const list: FillList = {
        key: 'details',
        add: '[data-mascot-add="details"]',
        size: () => 0,
        fields: [field('startTime')],
      };
      const surface = surfaceWith(list);
      const report = await playFill(
        surface,
        recorder().access,
        matchPreview(surface, [{ field: 'details[0].startTime', value: '09:00' }]),
        fill,
        STILL_TIMING,
      );

      expect(report.missing).toEqual(['details.0.startTime']);
    });
  });

  describe('abrir un formulario que vive detrás de una pestaña', () => {
    const opener: FillOpener = {
      id: 'schedule',
      tools: ['create_schedule'],
      screen: 'DASHBOARD',
      reveal: ['[data-mascot-reveal="tab"]', '[data-mascot-reveal="subtab"]'],
      trigger: '[data-mascot-open="schedule"]',
    };

    it('pulsa las pestañas en orden y luego el botón', async () => {
      const pressed: string[] = [];
      host.innerHTML =
        '<button data-mascot-reveal="tab">Horarios</button>' +
        '<button data-mascot-reveal="subtab">Jornadas</button>';
      const tabs = Array.from(host.querySelectorAll('button'));
      tabs[0].addEventListener('click', () => {
        pressed.push('tab');
        // La sub-sección no existe hasta que se pulsa la pestaña.
        const button = document.createElement('button');
        button.setAttribute('data-mascot-open', 'schedule');
        button.textContent = 'Nueva jornada';
        button.addEventListener('click', () => pressed.push('abrir'));
        host.appendChild(button);
      });
      tabs[1].addEventListener('click', () => pressed.push('subtab'));

      expect(await playOpen(opener, STILL_TIMING, fill)).toBeTrue();
      expect(pressed).toEqual(['tab', 'subtab', 'abrir']);
    });

    it('no abre nada si la pestaña no está en pantalla', async () => {
      host.innerHTML = '<button data-mascot-open="schedule">Nueva jornada</button>';
      let pressed = 0;
      host.querySelector('button')!.addEventListener('click', () => (pressed += 1));

      expect(await playOpen(opener, STILL_TIMING, fill)).toBeFalse();
      expect(pressed).toBe(0);
    });
  });

  describe('un formulario que todavía está cargando', () => {
    it('no cuenta como presente hasta que tiene sus datos', async () => {
      let loaded = false;
      const surface: FillSurface = {
        id: 'tenant-profile',
        tools: ['update_tenant_profile'],
        ready: () => loaded,
        fields: [field('address')],
      };
      TestBed.runInInjectionContext(() => fill.register(surface, recorder().access));

      expect(fill.forTool('update_tenant_profile')).toBeNull();
      loaded = true;
      expect(fill.forTool('update_tenant_profile')?.surface).toBe(surface);
    });

    it('la espera lo recoge en cuanto carga', async () => {
      let loaded = false;
      TestBed.runInInjectionContext(() =>
        fill.register(
          { id: 'late', tools: ['late_tool'], ready: () => loaded, fields: [field('one')] },
          recorder().access,
        ),
      );
      setTimeout(() => (loaded = true), 150);

      expect(await fill.waitForTool('late_tool', 1500)).not.toBeNull();
    });
  });

  describe('abrir un formulario por su nombre', () => {
    it('lo encuentra por el id que manda un OPEN_DIALOG', () => {
      const opener: FillOpener = { id: 'schedule', screen: 'DASHBOARD', tools: ['create_schedule'], trigger: 'button' };
      TestBed.runInInjectionContext(() => fill.registerOpener(opener));

      expect(fill.openerFor('schedule')).toBe(opener);
      expect(fill.openerFor('inventado')).toBeNull();
    });
  });

  describe('saber abrir el formulario', () => {
    it('sólo ofrece abrirlo para sus tools', () => {
      TestBed.runInInjectionContext(() =>
        fill.registerOpener({
          id: 'measurement',
          tools: ['create_measurement', 'update_measurement'],
          screen: 'DASHBOARD',
          trigger: '[data-mascot-open="measurement"]',
        }),
      );

      expect(fill.openerForTool('create_measurement')?.id).toBe('measurement');
      expect(fill.openerForTool('update_measurement')?.id).toBe('measurement');
      expect(fill.openerForTool('create_appointment')).toBeNull();
    });
  });
});
