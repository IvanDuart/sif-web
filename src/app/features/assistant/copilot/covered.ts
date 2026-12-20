import { anchorSelectors } from '../mascot/fill/animated-fill';
import type { FillSurface } from '../mascot/fill/descriptor';
import type { ToolResult } from './client-tool.model';

/**
 * Si un formulario está **detrás** de un diálogo abierto (`coveredForm` de
 * alkimia).
 *
 * Escribir en un formulario tapado es escribir donde la persona no ve: la
 * mascota se iba a los campos del diálogo de encima que se llamaban igual
 * (`findAnchor` mira primero el diálogo de arriba), y los cambios que ese
 * diálogo ya tenía se quedaban sin guardar mientras ella decía «hecho».
 *
 * Solo cuentan los diálogos **modales** (`tui-modal` pone `aria-modal`): un
 * desplegable abierto también es `role="dialog"`, pero no tapa nada.
 */

/** Un diálogo modal de la página. */
export const MODAL = '[role="dialog"][aria-modal="true"]';

/** Lo que es de la propia mascota: su armario es modal y no tapa ningún formulario. */
const OWN = 'app-mascot-launcher, app-mascot-wardrobe, app-mascot-bar';

function isVisible(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/** Los modales abiertos de la página, en orden del DOM: el último está encima. */
export function openModals(root: ParentNode = document): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(MODAL)).filter(
    (modal) => isVisible(modal) && modal.closest(OWN) === null,
  );
}

/** El modal de más arriba, o `null`. */
export function topModal(root: ParentNode = document): HTMLElement | null {
  const modals = openModals(root);
  return modals[modals.length - 1] ?? null;
}

/** Cómo se llama un modal para quien lo mira: su título. */
export function modalTitle(modal: Element): string | null {
  const labelledBy = modal.getAttribute('aria-labelledby');
  const byId = labelledBy ? modal.ownerDocument.getElementById(labelledBy) : null;
  const heading = byId ?? modal.querySelector('h1, h2, h3, [tuiHeader] *, header');
  const text = heading?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  return text === '' ? null : text;
}

/** La página, cuando el formulario no está en ningún modal. */
export const PAGE = 'page';
export type Place = HTMLElement | typeof PAGE;

/**
 * Dónde vive el formulario: en qué modal, o en la página.
 *
 * No basta con buscar el primer campo: un campo suelto (`formcontrolname="date"`)
 * puede estar a la vez en el formulario tapado y en el modal de encima. Cada
 * campo vota por los sitios donde aparece y gana el que más votos tiene; en un
 * empate, el de más arriba, que es el que NO da el formulario por tapado.
 *
 * `null` si no aparece ninguno de sus campos: entonces no se sabe, y no se
 * acusa a nadie de estar tapado.
 */
export function placeOf(surface: FillSurface, root: ParentNode = document): Place | null {
  const modals = openModals(root);
  const votes = new Map<Place, number>();

  for (const field of surface.fields) {
    for (const selector of anchorSelectors(surface.id, field)) {
      const matches = Array.from(root.querySelectorAll<HTMLElement>(selector));
      if (matches.length === 0) continue;
      const places = new Set<Place>();
      for (const match of matches) {
        const modal = modals.filter((candidate) => candidate.contains(match)).pop();
        places.add(modal ?? PAGE);
      }
      for (const place of places) votes.set(place, (votes.get(place) ?? 0) + 1);
      break;
    }
  }

  if (votes.size === 0) return null;
  const order: Place[] = [PAGE, ...modals];
  let best: Place | null = null;
  let bestVotes = 0;
  for (const place of order) {
    const count = votes.get(place) ?? 0;
    if (count > 0 && count >= bestVotes) {
      best = place;
      bestVotes = count;
    }
  }
  return best;
}

/** Lo que tapa un formulario, y lo que la persona tendría que hacer antes. */
export interface Covering {
  /** El título del modal de encima, si tiene. */
  title: string | null;
  /** Ese modal tiene cambios sin guardar (`ng-dirty` de Angular). */
  unsaved: boolean;
}

/** Lo que dice el modal de encima: su título y si tiene cambios a medias. */
export function describeModal(modal: Element): Covering {
  return { title: modalTitle(modal), unsaved: modal.querySelector('form.ng-dirty, .ng-dirty') !== null };
}

/** Si el formulario está detrás de un modal abierto, y cuál; `null` si está a la vista. */
export function coveringModal(surface: FillSurface, root: ParentNode = document): Covering | null {
  const top = topModal(root);
  if (!top) return null;
  const place = placeOf(surface, root);
  if (place === null || place === top) return null;
  return describeModal(top);
}

/**
 * Si el botón que abre un formulario está tapado por un modal: la mascota lo
 * pulsaría por detrás y el formulario nuevo quedaría debajo de lo que la
 * persona tiene abierto.
 */
export function coveringTrigger(trigger: string, root: ParentNode = document): Covering | null {
  const top = topModal(root);
  if (!top) return null;
  const inside = Array.from(top.querySelectorAll(trigger)).some(isVisible);
  return inside ? null : describeModal(top);
}

/**
 * Lo que contestan `fill_`, `edit_` y `open_` cuando hay un modal encima: no se
 * ha escrito nada, y qué hacer primero. La mascota no guarda (lo hace la
 * persona), así que lo único que puede hacer es pedírselo.
 */
export function coveredResult(covering: Covering): ToolResult {
  const name = covering.title ? `«${covering.title}»` : 'Un diálogo';
  return {
    ok: false,
    reason: 'covered_by_dialog',
    dialog: covering.title,
    unsaved: covering.unsaved,
    note: covering.unsaved
      ? `${name} está abierto encima, con cambios sin guardar, y tapa el formulario. No he escrito nada. `
        + 'Pide a la persona que lo guarde o lo cierre y vuelve a intentarlo después. No digas que está hecho.'
      : `${name} está abierto encima y tapa el formulario. No he escrito nada. `
        + 'Pide a la persona que lo cierre y vuelve a intentarlo después.',
  };
}
