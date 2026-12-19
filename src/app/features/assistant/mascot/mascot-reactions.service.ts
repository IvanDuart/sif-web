import { Injectable, inject } from '@angular/core';

import { MascotMoodService, type MoodKind } from './mascot-mood.service';
import { MascotPreferencesService } from './mascot-preferences.service';
import { MascotStateService } from '../mascot-state.service';

/**
 * Lo que pasa en la consulta también le llega a la mascota, no sólo los clics.
 *
 * Son gestos y nada más: no dice nada ni ofrece nada, así que no compiten con
 * los tips ni con los hitos por la nota. Una cita que se da por hecha la
 * alegra; una medición nueva la apunta en su tablilla. Cada fruta lo hace a su
 * manera, porque la escena la pinta el orbe con su personalidad.
 *
 * Cuelga de `mascotWritesInterceptor`, que ya ve todas las escrituras que
 * acaban bien, y de las celebraciones de las preferencias: quien las apagó no
 * quiere tampoco que se ponga a dar saltos.
 */
export interface Reaction {
  method: string;
  /** Contra el camino de la petición, sin la query. */
  pattern: RegExp;
  /** Mirar el cuerpo cuando el camino no basta (el estado de una cita). */
  when?: (body: unknown) => boolean;
  mood: MoodKind;
}

const statusIs = (status: string) => (body: unknown) =>
  typeof body === 'object' && body !== null && (body as { status?: unknown }).status === status;

export const REACTIONS: readonly Reaction[] = [
  {
    method: 'PATCH',
    pattern: /\/tenant\/[^/]+\/appointments\/[^/]+\/status$/,
    when: statusIs('COMPLETED'),
    mood: 'cheer',
  },
  {
    method: 'POST',
    pattern: /\/tenant\/[^/]+\/users\/[^/]+\/measurements$/,
    mood: 'notes',
  },
];

/** El gesto que merece esa escritura, si merece alguno. */
export function reactionFor(method: string, url: string, body: unknown): MoodKind | null {
  const path = url.split('?')[0];
  const reaction = REACTIONS.find(
    (entry) => entry.method === method && entry.pattern.test(path) && (entry.when?.(body) ?? true),
  );
  return reaction?.mood ?? null;
}

@Injectable({ providedIn: 'root' })
export class MascotReactionsService {
  private readonly mood = inject(MascotMoodService);
  private readonly state = inject(MascotStateService);
  private readonly preferences = inject(MascotPreferencesService);

  noticeWrite(method: string, url: string, body: unknown): void {
    const kind = reactionFor(method, url, body);
    if (!kind) return;
    // Un gesto encima de otro lo tapa: si ya siente algo (un hito, un error),
    // eso importa más que esto.
    if (!this.preferences.celebrations() || !this.state.visible() || this.mood.mood() !== null) return;
    this.mood.feel(kind);
  }
}
