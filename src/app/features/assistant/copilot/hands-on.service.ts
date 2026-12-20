import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, inject, signal } from '@angular/core';

import type { FillSurface } from '../mascot/fill/descriptor';
import { MascotFillService } from '../mascot/fill/mascot-fill.service';
import { modalTitle, openModals, placeOf, topModal } from './covered';
import { QuestionService } from './question.service';
import { RowMarksService, type WriteInfo } from './row-marks.service';

/**
 * Lo que la persona hace **a mano** con un formulario que Nuti rellenó
 * (`handsOn` de alkimia): lo guarda ella, o lo cierra sin guardar.
 *
 * Nuti rellena y guarda la persona, así que lo normal es que el turno acabe con
 * «revísalo y guárdalo». Lo que pase después no lo veía nadie: en el turno
 * siguiente el modelo no sabía si se guardó, y podía volver a rellenarlo o dar
 * por hecho lo que se descartó. Ahora Nuti lo nota, lo dice, y el modelo lo
 * lee en el contexto de la página (`personTookOver`).
 *
 * Si la persona cierra el formulario mientras Nuti todavía trabaja en él, ha
 * tomado el control: Nuti suelta la tarea en vez de pelearse con ella.
 */
export type TakeoverKind = 'saved' | 'discarded';

export interface Takeover {
  kind: TakeoverKind;
  /** El formulario como lo conoce la persona: el título de su diálogo. */
  form: string;
  at: number;
}

/** Lo que Nuti dice cuando nota algo: una clave de `assistant.*` y el formulario. */
export type HandsOnLine = 'hands_on_saved' | 'hands_on_discarded' | 'hands_on_let_go';

/**
 * Lo que el estado de la mascota presta: soltar la tarea y decir algo. Se
 * engancha desde fuera para que este servicio no dependa ni del estado (se
 * cerraría un círculo) ni de i18n.
 */
export interface HandsOnHooks {
  /** Hay un turno en marcha. */
  working(): boolean;
  /** Para el turno. */
  stop(): void;
  /** Lo dice con su nota, y lo celebra si es un guardado. */
  say(line: HandsOnLine, form: string): void;
}

/** Un formulario que se va así de pronto tras un clic o una tecla de la persona, se fue por ella. */
export const PERSON_CLOSE_MS = 1500;
/** Uno que vuelve así de pronto sólo se volvió a montar: no se cerró. */
export const GONE_SETTLE_MS = 300;
/** Lo que se espera la escritura del Guardar que pulsó la persona. */
export const SAVE_WAIT_MS = 15_000;
/** Lo que dura como noticia para el modelo. */
export const TAKEOVER_NEWS_MS = 10 * 60_000;

/** Lo que dice un botón que cierra sin guardar. */
const CLOSING = /^(cancelar|cerrar|descartar|salir|cancel|close|discard)\b/i;
/** El ✕ de los diálogos de Taiga. */
const CLOSE_X = '[tuiButtonX]';
/** Lo de la propia mascota: sus pulsaciones no son de la persona trabajando la página. */
const OWN = 'app-mascot-launcher, app-mascot-bar, app-mascot-wardrobe';
const SUBMIT_ATTR = 'data-mascot-submit';

@Injectable({ providedIn: 'root' })
export class HandsOnService {
  private readonly document = inject(DOCUMENT);
  private readonly fill = inject(MascotFillService);
  private readonly questions = inject(QuestionService);
  private readonly rowMarks = inject(RowMarksService);

  /** Lo último que hizo la persona a mano con un formulario de Nuti. */
  readonly last = signal<Takeover | null>(null);

  /** Los formularios que Nuti ha tocado y nadie ha guardado, por id, con su nombre. */
  private readonly worked = new Map<string, string>();
  /** Los que la persona empezó a cerrar mientras Nuti trabajaba: ya se dijo que los soltaba. */
  private readonly letGo = new Set<string>();
  /** El Guardar que acaba de pulsar la persona, esperando su escritura. */
  private saving: { id: string; label: string; until: number; quiet: boolean } | null = null;
  private lastInput = Number.NEGATIVE_INFINITY;
  private hooks: HandsOnHooks | null = null;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  /** Si un evento es de la persona: los clics de Nuti son `element.click()`, que no es `isTrusted`. */
  trusted: (event: Event) => boolean = (event) => event.isTrusted;

  constructor() {
    const onInput = (event: Event) => this.onInput(event);
    const onClick = (event: Event) => this.onClick(event);
    this.document.addEventListener('pointerdown', onInput, true);
    this.document.addEventListener('keydown', onInput, true);
    this.document.addEventListener('click', onClick, true);
    const stopWatching = this.fill.onRemoved((id) => this.onRemoved(id));

    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('pointerdown', onInput, true);
      this.document.removeEventListener('keydown', onInput, true);
      this.document.removeEventListener('click', onClick, true);
      stopWatching();
      this.timers.forEach(clearTimeout);
    });
  }

  /** El estado de la mascota se engancha aquí: así este servicio no lo inyecta y no se cierra un círculo. */
  connect(hooks: HandsOnHooks): void {
    this.hooks = hooks;
  }

  /** Nuti escribió en este formulario: desde ahora, lo que la persona haga con él se nota. */
  markWorked(surface: FillSurface): void {
    const place = placeOf(surface, this.document);
    const title = place && place !== 'page' ? modalTitle(place) : null;
    this.worked.set(surface.id, title ?? surface.id.replace(/[-_]+/g, ' '));
  }

  /** Ya no hay nada que notar de él. */
  release(id: string): void {
    this.worked.delete(id);
    this.letGo.delete(id);
  }

  /** Para las pruebas y al cambiar de sesión. */
  reset(): void {
    this.worked.clear();
    this.letGo.clear();
    this.saving = null;
    this.last.set(null);
  }

  /** Si Nuti tiene ese formulario a medias. */
  isWorked(id: string): boolean {
    return this.worked.has(id);
  }

  /**
   * Una escritura de la aplicación acabó (`mascotWritesInterceptor`). Si es la
   * del Guardar que acaba de pulsar la persona, ya se sabe si se guardó.
   */
  noticeWrite(ok: boolean, write: WriteInfo | null = null, now = Date.now()): void {
    const saving = this.saving;
    if (!saving) return;
    this.saving = null;
    if (now > saving.until || !ok) return;
    this.release(saving.id);
    // La fila que ha salido de aquí lleva su «Nueva» o «Modificado» en el listado.
    if (write) this.rowMarks.noticeSaved(write, now);
    // Mientras Nuti preguntaba, `ask_user` ya le cuenta al modelo que se guardó.
    if (saving.quiet) return;
    this.took({ kind: 'saved', form: saving.label, at: now });
  }

  /** Para el contexto de la página: lo que hizo la persona a mano hace poco, y qué significa. */
  context(now = Date.now()): Record<string, unknown> | undefined {
    const last = this.last();
    if (!last || now - last.at > TAKEOVER_NEWS_MS) return undefined;
    return {
      form: last.form,
      did: last.kind === 'saved' ? 'guardó a mano' : 'cerró sin guardar',
      note:
        last.kind === 'saved'
          ? 'Quien te habla guardó a mano este formulario que preparaste (háblale de tú: «lo has guardado»): ya está guardado. No lo repitas por tu cuenta; si ahora te pide otro igual o cambiarlo, hazlo.'
          : 'Quien te habla cerró sin guardar este formulario que preparaste (háblale de tú): no se guardó nada. No lo reabras por tu cuenta; si ahora te pide rellenarlo otra vez, hazlo.',
    };
  }

  // ── Lo que hace la persona ───────────────────────────────────────────

  private fromPerson(event: Event): boolean {
    if (!this.trusted(event)) return false;
    const target = event.target instanceof Element ? event.target : null;
    return !target?.closest(OWN);
  }

  private onInput(event: Event): void {
    if (!this.fromPerson(event)) return;
    this.lastInput = Date.now();
    if (event instanceof KeyboardEvent && event.key === 'Escape') this.takingOver(this.workedIn(topModal(this.document)));
  }

  private onClick(event: Event): void {
    if (!this.fromPerson(event) || !(event.target instanceof Element)) return;
    // Un clic también es la persona haciendo algo (un `.click()` no trae `pointerdown`).
    this.lastInput = Date.now();
    const target = event.target;

    const submit = target.closest<HTMLElement>(`[${SUBMIT_ATTR}]`);
    const id = submit?.getAttribute(SUBMIT_ATTR) ?? '';
    if (submit && this.worked.has(id) && !isDisabled(submit)) {
      this.saving = {
        id,
        label: this.worked.get(id) ?? id,
        until: Date.now() + SAVE_WAIT_MS,
        quiet: this.questions.current()?.kind === 'ask',
      };
      return;
    }

    const button = target.closest('button');
    if (!button) return;
    const modal = openModals(this.document).filter((candidate) => candidate.contains(button)).pop() ?? null;
    const name = (button.getAttribute('aria-label') || button.textContent || '').replace(/\s+/g, ' ').trim();
    if (button.matches(CLOSE_X) || CLOSING.test(name)) this.takingOver(this.workedIn(modal));
  }

  /**
   * La persona empieza a cerrar, sin guardar, el diálogo de un formulario en el
   * que Nuti todavía trabaja: lo suelta ya, antes del «¿Descartar cambios?»
   * que pueda sacar el propio diálogo.
   */
  private takingOver(id: string | null): void {
    if (!id || this.letGo.has(id) || !this.hooks?.working()) return;
    // Si Nuti está preguntando, la pregunta lo resuelve (se retira al cerrarse).
    if (this.questions.current()) return;
    this.letGo.add(id);
    this.hooks.stop();
    this.hooks.say('hands_on_let_go', this.worked.get(id) ?? id);
  }

  /** El formulario de Nuti que vive en ese diálogo, si hay alguno. */
  private workedIn(modal: HTMLElement | null): string | null {
    if (!modal) return null;
    for (const { surface } of this.fill.surfaces()) {
      if (this.worked.has(surface.id) && placeOf(surface, this.document) === modal) return surface.id;
    }
    return null;
  }

  private onRemoved(id: string): void {
    if (!this.worked.has(id)) return;
    const closedAt = Date.now();
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      // Volvió (se volvió a montar), o se está guardando: no es un descarte.
      if (this.fill.forId(id) || this.saving?.id === id) return;
      const label = this.worked.get(id) ?? id;
      const byPerson = closedAt - this.lastInput <= PERSON_CLOSE_MS;
      const alreadySaid = this.letGo.has(id);
      this.release(id);
      // Se fue sin que la persona hiciera nada: lo cerró Nuti al navegar, o la página cambió.
      if (!byPerson) return;

      const asking = this.questions.current();
      if (asking?.kind === 'ask') {
        // «Revísalo y guárdalo» con el formulario ya cerrado: la pregunta no
        // tiene respuesta posible. `ask_user` le cuenta al modelo qué pasó, así
        // que no se guarda para el turno siguiente: repetírselo allí lo leía
        // como una prohibición y se negaba a rellenarlo aunque se lo pidieran.
        this.questions.withdraw(asking.id);
        return;
      }
      this.last.set({ kind: 'discarded', form: label, at: Date.now() });
      if (alreadySaid) return;
      if (this.hooks?.working()) {
        this.hooks.stop();
        this.hooks.say('hands_on_let_go', label);
        return;
      }
      this.hooks?.say('hands_on_discarded', label);
    }, GONE_SETTLE_MS);
    this.timers.add(timer);
  }

  private took(takeover: Takeover): void {
    this.last.set(takeover);
    this.hooks?.say('hands_on_saved', takeover.form);
  }
}

function isDisabled(button: HTMLElement): boolean {
  return button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true';
}
