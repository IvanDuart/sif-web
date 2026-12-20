import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';

import { ORB, restingSpot, type Spot, type Viewport } from './placement';
import { DEFAULT_NEST, NEST_KEY, nestHigh, nestSpot, parseNest, sameNest, type Nest } from './nest';

export const REST_RIGHT = '--mascot-rest-right';
export const REST_BOTTOM = '--mascot-rest-bottom';
export const REST_LEFT = '--mascot-rest-left';
export const REST_TOP = '--mascot-rest-top';

function viewportNow(): Viewport {
  return { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
}

/**
 * Dónde descansa la mascota: la esquina de siempre o el sitio al que la
 * llevó la persona arrastrándola (`nest.ts`).
 *
 * El sitio se publica en variables CSS de la raíz (`--mascot-rest-*`, en px),
 * que leen el botón, sus notas y lo que va diciendo: así la transición la
 * lleva el navegador y no hay un render por píxel. En la esquina de siempre
 * NO se publica nada, y manda el CSS de siempre, safe-area incluida.
 */
@Injectable({ providedIn: 'root' })
export class MascotNestService {
  readonly nest = signal<Nest>(this.read());
  private readonly viewport = signal<Viewport>(viewportNow());

  /** En la esquina de siempre: nada que publicar. */
  readonly isDefault = computed(() => sameNest(this.nest(), DEFAULT_NEST));
  /** A la izquierda: las notas y la barra se abren hacia la derecha. */
  readonly left = computed(() => this.nest().side === 'left');
  /** En la mitad de arriba: las notas se abren por debajo. */
  readonly high = computed(() => nestHigh(this.nest(), this.viewport()));

  constructor() {
    const onResize = () => this.viewport.set(viewportNow());
    window.addEventListener('resize', onResize);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('resize', onResize));
    effect(() => this.publish(this.isDefault() ? null : nestSpot(this.nest(), this.viewport()), this.viewport()));
  }

  /** Su sitio en reposo ahora mismo, para medir viajes y miradas desde él. */
  restSpot(viewport: Viewport = viewportNow()): Spot {
    return this.isDefault() ? restingSpot(viewport) : nestSpot(this.nest(), viewport);
  }

  set(nest: Nest): void {
    this.nest.set(nest);
    try {
      if (sameNest(nest, DEFAULT_NEST)) localStorage.removeItem(NEST_KEY);
      else localStorage.setItem(NEST_KEY, JSON.stringify(nest));
    } catch {
      // Sin almacenamiento: se queda ahí hasta que se recargue.
    }
  }

  private read(): Nest {
    try {
      return parseNest(localStorage.getItem(NEST_KEY));
    } catch {
      return DEFAULT_NEST;
    }
  }

  private publish(spot: Spot | null, viewport: Viewport): void {
    const root = document.documentElement.style;
    if (!spot) {
      [REST_RIGHT, REST_BOTTOM, REST_LEFT, REST_TOP].forEach((name) => root.removeProperty(name));
      return;
    }
    root.setProperty(REST_LEFT, `${Math.round(spot.left)}px`);
    root.setProperty(REST_TOP, `${Math.round(spot.top)}px`);
    root.setProperty(REST_RIGHT, `${Math.round(viewport.width - spot.left - ORB)}px`);
    root.setProperty(REST_BOTTOM, `${Math.round(viewport.height - spot.top - ORB)}px`);
  }
}
