import { Injectable, computed, signal } from '@angular/core';

/** Qué le pasó a una fila: la creó o la cambió un formulario que preparó Nuti. */
export type RowMarkKind = 'new' | 'changed';

/** Cuánto dura la marca: es para encontrar lo recién hecho, no un estado. */
export const ROW_MARK_MS = 15 * 60_000;

/** Lo que dejó una escritura que acabó bien, tal como lo ve el interceptor. */
export interface WriteInfo {
  method: string;
  url: string;
  /** El cuerpo de la respuesta: de un `POST` sale el id de lo creado. */
  response: unknown;
}

/**
 * Las filas que Nuti ayudó a crear o a cambiar (el `CopilotRowMark` de alkimia).
 *
 * En sif la mascota no guarda: rellena y guarda la persona. Así que la marca se
 * pone cuando la persona guarda un formulario que Nuti preparó
 * (`HandsOnService`), y la fila que sale en el listado lleva su píldora
 * «Nueva» o «Modificado» un rato. Lo de «Sin guardar» de alkimia no tiene
 * equivalente: aquí no queda nada a medio guardar.
 */
@Injectable({ providedIn: 'root' })
export class RowMarksService {
  private readonly marks = signal<ReadonlyMap<string, { kind: RowMarkKind; until: number }>>(new Map());
  /** Para que una marca caducada desaparezca sin esperar a otra escritura. */
  private readonly tick = signal(0);

  /** Por id: lo que leen las filas. */
  readonly byId = computed(() => {
    this.tick();
    const now = Date.now();
    const live = new Map<string, RowMarkKind>();
    for (const [id, mark] of this.marks()) if (mark.until > now) live.set(id, mark.kind);
    return live as ReadonlyMap<string, RowMarkKind>;
  });

  mark(id: string, kind: RowMarkKind, now = Date.now()): void {
    // Lo que se creó y luego se retoca sigue siendo nuevo.
    const previous = this.marks().get(id);
    const next = new Map(this.marks());
    next.set(id, { kind: previous?.kind === 'new' ? 'new' : kind, until: now + ROW_MARK_MS });
    this.marks.set(next);
    setTimeout(() => this.tick.update((value) => value + 1), ROW_MARK_MS + 50);
  }

  /** La escritura de un Guardar: crea (`POST`) o cambia (`PUT`/`PATCH`). Un `DELETE` no deja fila. */
  noticeSaved(write: WriteInfo, now = Date.now()): void {
    const id = writtenId(write);
    if (!id) return;
    this.mark(id, write.method === 'POST' ? 'new' : 'changed', now);
  }

  clear(): void {
    this.marks.set(new Map());
  }
}

/** Un id como los del backend: un UUID, o un número. */
const ID = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+)$/i;

/**
 * De qué fila es esa escritura. Al crear, el id lo trae la respuesta; al
 * cambiar, va en la ruta (`…/measurements/<id>`), y si no, en la respuesta.
 */
export function writtenId({ method, url, response }: WriteInfo): string | null {
  if (method === 'DELETE') return null;
  const fromBody =
    typeof response === 'object' && response !== null && 'id' in response
      ? String((response as { id: unknown }).id ?? '')
      : '';
  if (method === 'POST') return ID.test(fromBody) ? fromBody : null;
  const last = url.split('?')[0].split('/').filter(Boolean).pop() ?? '';
  if (ID.test(last)) return last;
  return ID.test(fromBody) ? fromBody : null;
}
