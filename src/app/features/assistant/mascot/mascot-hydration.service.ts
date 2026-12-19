import { DestroyRef, Injectable, inject } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { MascotFillService } from './fill/mascot-fill.service';
import { MascotLifeService } from './mascot-life.service';
import { MascotLookService } from './mascot-look.service';
import { MascotMoodService } from './mascot-mood.service';
import { MascotPreferencesService } from './mascot-preferences.service';
import { MascotStateService } from '../mascot-state.service';

/**
 * Cada hora, la mascota bebe agua y te recuerda que bebas tú.
 *
 * Es un tip más a efectos de silencio: su id viaja en `silencedTips` con las
 * preferencias del centro (el backend no valida esos ids), así que "no me lo
 * recuerdes" vale en todos los navegadores sin tocar el backend, y el
 * interruptor general de la mascota proactiva también lo apaga.
 *
 * Cuándo **no** lo dice:
 *
 * - Mientras trabaja, pregunta algo o ya está diciendo otra cosa: espera al
 *   siguiente minuto libre en vez de pisarla.
 * - Con la persona fuera (pestaña oculta o sin actividad): beber delante de
 *   nadie no recuerda nada a nadie.
 * - Dos veces por haber dos pestañas: la hora del último aviso se guarda en el
 *   navegador, y la que llega tarde ve que ya se dijo.
 */

export const HYDRATION_TIP_ID = 'hydration.reminder';
export const HYDRATION_EVERY_MS = 60 * 60_000;
/** Cada cuánto se mira si toca. Un minuto de retraso no se nota en una hora. */
export const HYDRATION_CHECK_MS = 60_000;
/** Lo que se queda la nota. Tiene acciones, pero no se eterniza. */
export const HYDRATION_NOTE_MS = 12_000;
export const HYDRATION_LAST_KEY = 'mascota-agua-ultimo';

function readLast(): number | null {
  try {
    const raw = window.localStorage.getItem(HYDRATION_LAST_KEY);
    const value = raw === null ? NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

function writeLast(at: number): void {
  try {
    window.localStorage.setItem(HYDRATION_LAST_KEY, String(at));
  } catch {
    // Sin almacenamiento cada pestaña lleva su cuenta; tampoco es grave.
  }
}

@Injectable({ providedIn: 'root' })
export class MascotHydrationService {
  private readonly mood = inject(MascotMoodService);
  private readonly life = inject(MascotLifeService);
  private readonly look = inject(MascotLookService);
  private readonly state = inject(MascotStateService);
  private readonly fill = inject(MascotFillService);
  private readonly preferences = inject(MascotPreferencesService);
  private readonly transloco = inject(TranslocoService);

  /** Si no hay nada guardado, la cuenta empieza ahora: no se saluda bebiendo. */
  private last = readLast() ?? this.startCount();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Empieza a contar. Llamarlo dos veces no pone dos relojes. */
  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.check(), HYDRATION_CHECK_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Mira si toca y, si toca y se puede, lo dice. Devuelve si lo dijo. */
  check(now = Date.now()): boolean {
    // Otra pestaña pudo decirlo ya: lo guardado manda si es más reciente.
    this.last = Math.max(this.last, readLast() ?? this.last);
    if (now - this.last < HYDRATION_EVERY_MS) return false;
    if (!this.canSpeak()) return false;

    this.last = now;
    writeLast(now);
    this.remind();
    return true;
  }

  private remind(): void {
    const t = (key: string) => this.transloco.translate(`assistant.hydration.${key}`);
    this.life.attend();
    this.mood.feel('water');
    this.mood.say({
      title: t('title'),
      // La gota es la que más insiste: es su tema.
      text: t(this.look.skin() === 'gota' ? 'text_gota' : 'text'),
      ms: HYDRATION_NOTE_MS,
      actions: [
        {
          label: t('done'),
          primary: true,
          run: () => this.mood.feel('cheer', 1400),
        },
        {
          label: t('never'),
          run: () => this.preferences.silenceTip(HYDRATION_TIP_ID),
        },
      ],
    });
  }

  private canSpeak(): boolean {
    return (
      this.state.visible() &&
      !this.preferences.tipSilenced(HYDRATION_TIP_ID) &&
      !document.hidden &&
      !this.life.away() &&
      !this.busy()
    );
  }

  /** Ocupada, o diciendo ya algo que importa más que esto. */
  private busy(): boolean {
    return (
      this.state.open() ||
      this.state.wardrobeOpen() ||
      this.state.sending() ||
      this.state.resolvingAction() ||
      this.state.pendingAction() !== null ||
      this.fill.filling() ||
      this.mood.note() !== null
    );
  }

  private startCount(): number {
    const now = Date.now();
    writeLast(now);
    return now;
  }
}
