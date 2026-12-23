import { revealRows } from '../../copilot/insert-reveal';
import type { FieldAccess, FillField, FillList, FillOpener, FillSurface, FillValue } from './descriptor';
import type { MascotFillService } from './mascot-fill.service';

/**
 * El relleno animado (`animatedFill.ts` de alkimia). La mascota recorre el
 * formulario campo a campo: abre el paso que lo esconda, va hasta él, lo pulsa
 * y escribe. No guarda nada: al terminar, el formulario queda relleno y guarda
 * la persona.
 */

/** Un campo que la mascota puede señalar: `data-mascot-field="<formulario>.<campo>"`. */
export const FIELD_ATTR = 'data-mascot-field';
/** Lo que ha escrito la mascota, hasta que la persona lo toca (se pinta en `styles.less`). */
export const WRITTEN_ATTR = 'data-mascot-written';
/** El campo que la mascota está señalando, mientras lo explica. */
export const HIGHLIGHT_ATTR = 'data-mascot-highlight';

/** Lo que se queda señalando un campo antes de soltarlo. */
const HIGHLIGHT_MS = 2600;

export interface FillTiming {
  /** Viaje de un campo al siguiente. */
  hopMs: number;
  /** Lo que tarda la pulsación antes de que el valor empiece a cambiar. */
  clickMs: number;
  /** Pausa al terminar un campo, para que la vista lo siga. */
  pauseMs: number;
  /** Un paso de tecleo. */
  tickMs: number;
  /** Lo más que un campo puede tardar tecleando; un texto largo teclea a trozos. */
  typeBudgetMs: number;
  /** Lo que se le da a la pantalla para asentarse tras abrir un paso. */
  settleMs: number;
}

/** Un formulario de tres o cuatro campos tarda entre 3 y 5 s. */
export const DEFAULT_FILL_TIMING: FillTiming = {
  hopMs: 450,
  clickMs: 180,
  pauseMs: 260,
  tickMs: 28,
  typeBudgetMs: 2200,
  settleMs: 220,
};

/** Sin movimiento: va campo a campo igual, pero sin viaje ni tecleo. */
export const STILL_TIMING: FillTiming = {
  hopMs: 0,
  clickMs: 0,
  pauseMs: 0,
  tickMs: 0,
  typeBudgetMs: 0,
  settleMs: 60,
};

/**
 * Un formulario de 18 campos (una antropometría entera: peso, pliegues,
 * perímetros y bioimpedancia) a `DEFAULT_FILL_TIMING` tarda casi 16 s. Nadie
 * dicta 18 campos para mirar cómo la mascota viaja entre ellos: los primeros
 * se enseñan a ritmo normal —para que se vea qué hace— y a partir de ahí acelera,
 * como el «combo» de un juego. A los cuatro campos no se toca nada: es lo que
 * dura un formulario normal y verlo es parte de entenderlo.
 *
 * Los tres tiempos que se recortan son los del viaje por campo (`hopMs`,
 * `clickMs`, `pauseMs`); el tecleo y el asentamiento no, porque son los que
 * hacen legible lo que se escribe.
 */
const COMBO_WARMUP_STEPS = 3;
const COMBO_MID_STEPS = 7;
const COMBO_MID_FACTOR = 0.55;
const COMBO_FAST_FACTOR = 0.35;

/**
 * El `timing` de un campo según su posición en un relleno largo.
 *
 * `adaptive` en `false` devuelve el mismo `timing` sin tocarlo: es lo que
 * quieren los tests y quien pida un ritmo concreto. Con `totalSteps <= 4` no
 * hay combo que valga, así que también se devuelve tal cual.
 */
export function stepTimingFor(
  base: FillTiming,
  stepIndex: number,
  totalSteps: number,
  adaptive = true,
): FillTiming {
  if (!adaptive || totalSteps <= 4) return base;
  if (stepIndex < COMBO_WARMUP_STEPS) return base;
  const factor = stepIndex < COMBO_MID_STEPS ? COMBO_MID_FACTOR : COMBO_FAST_FACTOR;
  return {
    ...base,
    hopMs: Math.round(base.hopMs * factor),
    clickMs: Math.round(base.clickMs * factor),
    pauseMs: Math.round(base.pauseMs * factor),
  };
}

/**
 * Por qué un campo que SÍ estaba en pantalla no se quedó con el valor pedido.
 * Es la diferencia entre «no lo encontré» y «lo encontré y no lo quiso», que
 * es lo único que permite al modelo corregirse en vez de repetir.
 */
export type FillRejection =
  /** Un `choice` cuyo valor no está entre las opciones del formulario. */
  | 'unknown_option'
  /** `parse` no supo convertir el texto (una fecha imposible, una hora mal). */
  | 'unparsable'
  /** Se escribió y el formulario no se quedó con ello: lo pisó o lo rechazó. */
  | 'not_applied';

export interface FillRejected {
  field: string;
  reason: FillRejection;
}

/** Quien no quiera movimiento ve lo mismo, pero sin viaje ni tecleo. */
export function preferredTiming(): FillTiming {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? STILL_TIMING : DEFAULT_FILL_TIMING;
}

export interface FillReport {
  /** Los campos escritos, por su clave del formulario. */
  written: string[];
  /** Los que venían del asistente y no se encontraron en pantalla. */
  missing: string[];
  /** Los que estaban y no aceptaron el valor. */
  rejected: FillRejected[];
  /** Los obligatorios que siguen vacíos al terminar, estuvieran o no en la petición. */
  missingRequired: string[];
}

function quote(value: string): string {
  return `"${value.replace(/["\\]/g, '\\$&')}"`;
}

function isVisible(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** Por dónde se busca un campo en la pantalla, del más preciso al más suelto. */
export function anchorSelectors(surfaceId: string, field: FillField): string[] {
  return [
    ...(field.anchor ? [field.anchor] : []),
    `[${FIELD_ATTR}=${quote(`${surfaceId}.${field.key}`)}]`,
    `[formcontrolname=${quote(field.key)}]`,
    `[name=${quote(field.key)}]`,
  ];
}

/**
 * Dónde está el campo en la pantalla. Se busca por su ancla propia, por el
 * `data-mascot-field` del formulario y por el `formControlName`, que en los
 * diálogos de esta app ya nombra cada control: así un formulario reactivo no
 * necesita marcar nada.
 */
export function findAnchor(
  surfaceId: string,
  field: FillField,
  root: ParentNode = document,
): HTMLElement | null {
  const selectors = anchorSelectors(surfaceId, field);
  // El diálogo de más arriba primero: un desplegable abierto dentro de un
  // formulario es a su vez un diálogo encima, y el campo puede estar debajo.
  const dialogs = Array.from(root.querySelectorAll('[role="dialog"]')).reverse();
  for (const scope of [...dialogs, root]) {
    for (const selector of selectors) {
      const matches = Array.from(scope.querySelectorAll<HTMLElement>(selector));
      if (matches.length === 0) continue;
      return matches.find(isVisible) ?? matches[0];
    }
  }
  return null;
}

/** Lo que se teclea letra a letra; lo demás se pone de golpe. */
function isTypeable(field: FillField, anchor: HTMLElement): boolean {
  if (field.kind !== 'text' && field.kind !== 'number') return false;
  if (anchor instanceof HTMLTextAreaElement) return true;
  return anchor instanceof HTMLInputElement && ['text', 'search', 'number', ''].includes(anchor.type);
}

/** Lo que el campo tiene escrito ahora, como texto. */
function currentText(field: FillField, access: FieldAccess): string {
  const value = access.get(field.key);
  return value === null || value === undefined ? '' : String(value);
}

/** El elemento que SE VE como campo: el `tui-textfield` que envuelve al input, si lo hay. */
export function visualTarget(anchor: HTMLElement): HTMLElement {
  return anchor.closest<HTMLElement>('tui-textfield, [tuiTextfield], label') ?? anchor;
}

function markWritten(anchor: HTMLElement): void {
  const box = visualTarget(anchor);
  box.setAttribute(WRITTEN_ATTR, '');
  const forget = () => {
    box.removeAttribute(WRITTEN_ATTR);
    box.removeEventListener('input', forget);
    box.removeEventListener('focusin', forget);
  };
  // Se borra en cuanto la persona lo toca: deja de ser lo que escribió la mascota.
  setTimeout(() => {
    box.addEventListener('input', forget);
    box.addEventListener('focusin', forget);
  }, 0);
}

/**
 * Cambia el campo de `from` a `to` como lo edita una persona, no como lo
 * imprime una impresora: lo que los dos textos comparten al principio y al
 * final se queda en pantalla, se borra sólo el trozo viejo que se va y se
 * teclea el nuevo en su sitio. Teclear el valor entero desde cero borraría un
 * campo que ya tiene contenido para reescribirlo, que es justo lo que una
 * edición no debe parecer.
 */
export async function typeChange(
  field: FillField,
  access: FieldAccess,
  from: string,
  to: string,
  timing: FillTiming,
  fill: MascotFillService,
  /**
   * El control donde se teclea. Con él, los pasos intermedios se escriben en el
   * DOM y se avisan con `input`, como teclea una persona.
   *
   * Sin él se escribía por `access.set(..., { silent: true })`, y eso depende de
   * cómo haya enlazado sus campos cada diálogo: con `formAccess` (formulario
   * reactivo) el valor llega al DOM y se ve teclear; con `bindingAccess` sobre
   * una propiedad plana con `[(ngModel)]`, no —`silent` se salta el `after()` y
   * una propiedad no es una señal, así que nada repinta hasta la escritura
   * final—. Medido el 2026-11-13: la plantilla tecleaba y la receta aparecía de
   * golpe, con el mismo código de animación.
   *
   * Un `input` lo escuchan igual `ngModel` y `formControlName`, así que esto
   * funciona con los dos sin que ninguno sepa del otro.
   */
  anchor?: HTMLElement | null,
): Promise<void> {
  const shared = Math.min(from.length, to.length);
  let head = 0;
  while (head < shared && from[head] === to[head]) head += 1;
  let tail = 0;
  while (tail < shared - head && from[from.length - 1 - tail] === to[to.length - 1 - tail]) tail += 1;

  const prefix = to.slice(0, head);
  const suffix = tail > 0 ? to.slice(to.length - tail) : '';
  const oldMiddle = from.slice(head, from.length - tail);
  const newMiddle = to.slice(head, to.length - tail);

  const control = anchor instanceof HTMLInputElement || anchor instanceof HTMLTextAreaElement
    ? anchor
    : null;
  const write = (middle: string) => {
    const text = prefix + middle + suffix;
    if (control) {
      // Los pasos intermedios NO se parsean: media fecha o medio número no se
      // puede traducir y `parse` devolvería null, que vaciaría el campo. El
      // valor bueno y parseado lo escribe `playField` al terminar.
      control.value = text;
      control.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    access.set(field.key, field.parse ? field.parse(text) : text, { silent: true });
  };

  const steps = oldMiddle.length + newMiddle.length;
  if (steps === 0 || timing.tickMs === 0) return;
  // Un texto largo va a trozos en vez de tardar más: el presupuesto manda.
  const chunk = Math.max(1, Math.ceil((steps * timing.tickMs) / timing.typeBudgetMs));

  for (let at = oldMiddle.length; at > 0 && !fill.skipRequested; at -= chunk) {
    write(oldMiddle.slice(0, Math.max(0, at - chunk)));
    await fill.wait(timing.tickMs);
  }
  for (let at = 0; at < newMiddle.length && !fill.skipRequested; at += chunk) {
    write(newMiddle.slice(0, Math.min(newMiddle.length, at + chunk)));
    await fill.wait(timing.tickMs);
  }
}

/** Lleva la mascota hasta el elemento y espera a que llegue. */
/** Lleva la mascota hasta un elemento y espera a que llegue. */
export async function goToElement(element: HTMLElement, timing: FillTiming, fill: MascotFillService): Promise<boolean> {
  if (fill.skipRequested) return false;
  element.scrollIntoView({ block: 'center', behavior: timing.hopMs > 0 ? 'smooth' : 'auto' });
  fill.hopMs.set(timing.hopMs);
  fill.target.set(element);
  await fill.wait(timing.hopMs);
  return !fill.skipRequested;
}

/** Abre lo que esconda el campo (un paso, una pestaña), pulsándolo como haría una persona. */
async function reveal(
  surfaceId: string,
  field: FillField,
  timing: FillTiming,
  fill: MascotFillService,
): Promise<void> {
  if (!field.reveal) return;
  // Si el campo ya está en pantalla no hace falta abrir nada.
  const showing = findAnchor(surfaceId, field);
  if (showing && isVisible(showing)) return;
  for (const step of typeof field.reveal === 'string' ? [field.reveal] : field.reveal) {
    const trigger = document.querySelector<HTMLElement>(step);
    if (!trigger || !isVisible(trigger)) return;
    if (!(await goToElement(trigger, timing, fill))) return;
    fill.presses.update((count) => count + 1);
    trigger.click();
    await fill.wait(timing.settleMs);
  }
}

/** Va hasta el primer botón visible que encaje y lo pulsa. */
/** Pulsa el primero que se vea de ese selector: una pestaña, un paso. */
export async function pressFirstVisible(
  selector: string,
  timing: FillTiming,
  fill: MascotFillService,
): Promise<boolean> {
  const target = Array.from(document.querySelectorAll<HTMLElement>(selector)).find(isVisible);
  if (!target) return false;
  if (!(await goToElement(target, timing, fill))) return false;
  fill.presses.update((count) => count + 1);
  target.click();
  await fill.wait(timing.settleMs);
  return !fill.skipRequested;
}

/**
 * Añade filas hasta que la lista tenga las que hacen falta: la mascota va al
 * botón de añadir y lo pulsa una vez por fila, como haría una persona. Si el
 * botón no está (o deja de crecer) se para, y el campo de esa fila se dará por
 * no encontrado como cualquier otro.
 */
async function growList(
  grow: { list: FillList; rows: number },
  timing: FillTiming,
  fill: MascotFillService,
): Promise<boolean> {
  const { list, rows } = grow;
  const started = list.size();
  while (list.size() < rows) {
    if (fill.skipRequested) return false;
    const before = list.size();
    fill.saying.set({ key: 'assistant.fill_adding' });
    if (!(await pressFirstVisible(list.add, timing, fill))) return false;
    // Si pulsar no añadió nada, seguir sería un bucle infinito.
    if (list.size() <= before) return false;
  }
  // Las filas nuevas entran una a una: de golpe la tabla pega un salto y no
  // hay forma de ver qué se ha añadido ni en qué orden.
  if (list.size() > started) revealRows(list.key, started, list.size());
  return true;
}

/**
 * Abre un formulario que no está en pantalla: la mascota va hasta el botón y
 * lo pulsa, como haría una persona (el `open()` del `CopilotOpener` de
 * alkimia, aquí siempre conduciendo los controles de la propia página).
 *
 * Devuelve si llegó a pulsar. No espera a que el formulario monte: de eso se
 * encarga quien llama, con `waitForTool`.
 */
export async function playOpen(
  opener: FillOpener,
  timing: FillTiming,
  fill: MascotFillService,
): Promise<boolean> {
  if (fill.skipRequested) return false;

  // El botón puede vivir detrás de una pestaña que ni siquiera está montada
  // (los ajustes montan sólo la sección activa): primero las pestañas, en
  // orden, y sólo después se busca el botón.
  for (const step of opener.reveal ?? []) {
    fill.saying.set({ key: 'assistant.fill_opening' });
    if (!(await pressFirstVisible(step, timing, fill))) return false;
  }

  // La misma acción suele estar repetida en la página (cabecera, tarjeta,
  // estado vacío): vale la primera que se vea de verdad.
  const triggers = Array.from(document.querySelectorAll<HTMLElement>(opener.trigger));
  const trigger = triggers.find(isVisible);
  if (!trigger) return false;

  fill.saying.set({ key: 'assistant.fill_opening' });
  if (!(await goToElement(trigger, timing, fill))) return false;
  fill.presses.update((count) => count + 1);
  trigger.click();
  await fill.wait(timing.settleMs);
  return !fill.skipRequested;
}

/** Cómo acabó un campo. */
type FillOutcome = 'written' | 'missing' | FillRejection;

/** Escribe un campo: va hasta él, lo pulsa y pone el valor. */
async function playField(
  surface: FillSurface,
  field: FillField,
  raw: string,
  access: FieldAccess,
  timing: FillTiming,
  fill: MascotFillService,
): Promise<FillOutcome> {
  await reveal(surface.id, field, timing, fill);
  const anchor = findAnchor(surface.id, field);
  if (!anchor || fill.skipRequested) return 'missing';

  fill.saying.set({ key: 'assistant.fill_writing', values: { field: fieldLabel(anchor, field) } });
  if (!(await goToElement(visualTarget(anchor), timing, fill))) return 'missing';

  fill.presses.update((count) => count + 1);
  anchor.focus?.({ preventScroll: true });
  await fill.wait(timing.clickMs);
  if (fill.skipRequested) return 'missing';

  const parsed = field.parse ? field.parse(raw) : raw;
  // `parse` devuelve `null` cuando no sabe traducir (`surfaces/parse.ts`).
  // Escribir eso vaciaría el campo, así que no se escribe y se cuenta por qué:
  // en un `choice` el valor no estaba entre las opciones, y en lo demás el
  // texto no tenía la forma que el control espera.
  if (parsed === null || parsed === undefined) {
    return field.kind === 'choice' && field.options ? 'unknown_option' : 'unparsable';
  }

  if (isTypeable(field, anchor)) {
    await typeChange(field, access, currentText(field, access), raw, timing, fill, anchor);
  }
  // Siempre la escritura final y validada, teclee o no: lo tecleado son pasos
  // intermedios y silenciosos.
  access.set(field.key, parsed);

  // Lo que el formulario tiene AHORA, no lo que se le pidió: un control puede
  // ignorar el valor (fuera de su rango, una fecha que su `min` no admite) sin
  // decir nada, y el modelo tiene que enterarse.
  if (!kept(field, access, parsed)) return 'not_applied';

  markWritten(anchor);
  await fill.wait(timing.pauseMs);
  return 'written';
}

/** Lo que se escribió, ¿sigue ahí? Se compara por su texto: basta y vale para todo. */
function kept(field: FillField, access: FieldAccess, parsed: unknown): boolean {
  const now = access.get(field.key);
  if (now === null || now === undefined) return false;
  return String(now) === String(parsed);
}

/** Cómo se llama el campo para quien mira: su etiqueta, o su clave si no tiene. */
export function fieldLabel(anchor: HTMLElement | null, field: FillField): string {
  if (!anchor) return field.key;
  const id = anchor.getAttribute('id');
  const label = id ? document.querySelector<HTMLElement>(`label[for=${quote(id)}]`) : null;
  const text = labelText(label ?? anchor.closest('label'));
  return text && text.length > 0 ? text : field.key;
}

/**
 * El texto de una etiqueta sin lo que lleva dentro el campo: con la etiqueta
 * encima (`<label tuiLabel><span>Texto</span><tui-textfield>…`) el label
 * envuelve también al control y su `textContent` arrastraría sufijos o
 * contenido del campo.
 */
function labelText(label: HTMLElement | null): string | undefined {
  if (!label) return undefined;
  if (!label.querySelector('tui-textfield')) return label.textContent?.trim();
  const own = Array.from(label.childNodes).filter((node) => node.nodeName !== 'TUI-TEXTFIELD');
  return own.map((node) => node.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Recorre el formulario y lo rellena. Devuelve qué escribió y qué no encontró,
 * para que el asistente lo cuente.
 */
export async function playFill(
  surface: FillSurface,
  access: FieldAccess,
  values: readonly FillValue[],
  fill: MascotFillService,
  /**
   * Sin `timing` se usa `DEFAULT_FILL_TIMING` y se activa el combo (abajo). Un
   * `timing` explícito se respeta tal cual: quien lo pasa —los tests, un
   * llamador que quiere un ritmo fijo— sabe mejor que nadie lo que quiere.
   */
  timing?: FillTiming,
  /**
   * Se espera aquí ANTES de cada campo, nunca a mitad de uno: es donde encaja
   * la pausa (`CursorService`). Una pausa que dejara un campo escrito a medias
   * sería peor que no poder pausar.
   */
  beforeEach: () => Promise<void> = () => Promise.resolve(),
  /**
   * Aceleración progresiva en rellenos largos (`stepTimingFor`). Por defecto se
   * activa cuando el llamador no pidió un `timing` propio; también se puede
   * pedir con un `timing` dado pasando `true`. `false` lo apaga del todo.
   */
  adaptiveTiming: boolean = timing === undefined || timing === DEFAULT_FILL_TIMING,
): Promise<FillReport> {
  const base = timing ?? DEFAULT_FILL_TIMING;
  const report: FillReport = { written: [], missing: [], rejected: [], missingRequired: [] };
  fill.begin();
  const stop = watchForTakeover(fill);
  try {
    for (let i = 0; i < values.length; i += 1) {
      const { field, raw, grow } = values[i];
      // El combo se calcula campo a campo sobre el plan entero: los primeros
      // del formulario se ven llegar y los últimos vuelan.
      const stepTiming = stepTimingFor(base, i, values.length, adaptiveTiming);
      await beforeEach();
      if (fill.skipRequested) {
        report.missing.push(field.key);
        continue;
      }
      // La fila donde va este campo puede no existir todavía: se crea antes.
      if (grow && !(await growList(grow, stepTiming, fill))) {
        report.missing.push(field.key);
        continue;
      }
      const outcome = await playField(surface, field, raw, access, stepTiming, fill);
      if (outcome === 'written') report.written.push(field.key);
      else if (outcome === 'missing') report.missing.push(field.key);
      else report.rejected.push({ field: field.key, reason: outcome });
    }
  } finally {
    stop();
    fill.end();
    report.missingRequired = [...(access.missingRequired?.() ?? [])];
    // Cómo acabó, en la cara: si algo se rechazó —o no se encontró nada de lo
    // que había que escribir— se queda confusa; si escribió y nadie le dijo
    // que no, se da por satisfecha. Dura poco y no pisa un turno en marcha.
    if (report.rejected.length > 0 || (report.missing.length > 0 && report.written.length === 0)) {
      fill.flashMode('confused', 1600);
    } else if (report.written.length > 0 && report.rejected.length === 0) {
      fill.flashMode('done', 1400);
    }
  }
  return report;
}

/** Si la persona se pone a escribir o pulsa Esc, la mascota se aparta y termina de golpe. */
function watchForTakeover(fill: MascotFillService): () => void {
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') fill.requestSkip();
  };
  const onPointer = (event: PointerEvent) => {
    const at = event.target as HTMLElement | null;
    if (at?.closest('input, textarea, select, button')) fill.requestSkip();
  };
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('pointerdown', onPointer, true);
  return () => {
    document.removeEventListener('keydown', onKey, true);
    document.removeEventListener('pointerdown', onPointer, true);
  };
}

/**
 * Señala un campo sin tocarlo: la mascota lo descubre si hace falta, va hasta
 * él y se queda ahí mientras el asistente lo explica (el `HIGHLIGHT` del
 * contrato, `doc/contrato-api/assistant/assistant-frontend.md` §4).
 *
 * No escribe ni retira ninguna acción, así que si la persona está a medias de
 * algo lo único que pasa es que la mascota se asoma. Devuelve si llegó a
 * encontrarlo.
 */
export async function playHighlight(
  surface: FillSurface,
  field: FillField,
  timing: FillTiming,
  fill: MascotFillService,
): Promise<boolean> {
  fill.begin();
  const stop = watchForTakeover(fill);
  try {
    await reveal(surface.id, field, timing, fill);
    const anchor = findAnchor(surface.id, field);
    if (!anchor || fill.skipRequested) return false;

    const spot = visualTarget(anchor);
    if (!(await goToElement(spot, timing, fill))) return false;

    fill.saying.set({ key: 'assistant.highlight_field', values: { field: fieldLabel(anchor, field) } });
    spot.setAttribute(HIGHLIGHT_ATTR, '');
    try {
      await fill.wait(HIGHLIGHT_MS);
    } finally {
      spot.removeAttribute(HIGHLIGHT_ATTR);
    }
    return true;
  } finally {
    stop();
    fill.end();
  }
}
