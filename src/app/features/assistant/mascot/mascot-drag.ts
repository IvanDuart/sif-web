import { DragPhysics, type Point } from './drag-physics';
import { CORNERS, landingNest, nestSpot, type Nest } from './nest';
import { ORB, type Viewport } from './placement';

/** Una pulsación pasa a arrastre al moverse esto (más con el dedo, que tiembla), o al mantenerla así en táctil. */
const MOUSE_SLOP = 4;
const TOUCH_SLOP = 8;
const TOUCH_HOLD_MS = 250;
/** Al aterrizar mira a la página durante esto. */
const GLANCE_MS = 900;
/** Al cogerla mira hacia arriba, con los ojos muy abiertos, durante esto. */
const WIDE_MS = 420;
/** La velocidad del puntero se mide en los últimos tantos ms. */
const VELOCITY_WINDOW_MS = 90;

export interface Gaze {
  dx: number;
  dy: number;
}

export interface DragHost {
  /** Se puede coger ahora (en reposo, sin nada más en marcha). */
  enabled(): boolean;
  /** Sin animaciones: sigue al puntero y aterriza, sin física. */
  still(): boolean;
  /** El botón (se mueve) y el cuerpo de dentro (se balancea y se aplasta). */
  button(): HTMLElement | null;
  body(): HTMLElement | null;
  /** Empezó o acabó: el botón deja su propia transición mientras dura. */
  active(active: boolean): void;
  /** Adónde miran sus ojos; `null` es su mirada de siempre. */
  look(gaze: Gaze | null): void;
  /** Aterrizó en ese nido: el sitio queda publicado y el botón vuelve a lo suyo. */
  land(nest: Nest): void;
}

interface Sample {
  x: number;
  y: number;
  t: number;
}

function viewportNow(): Viewport {
  return { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
}

function velocityOf(samples: Sample[], now: number): Point {
  const recent = samples.filter((sample) => now - sample.t < VELOCITY_WINDOW_MS);
  if (recent.length < 2) return { x: 0, y: 0 };
  const first = recent[0];
  const last = recent[recent.length - 1];
  const seconds = Math.max(16, last.t - first.t) / 1000;
  return { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds };
}

const toPoint = (spot: { left: number; top: number }): Point => ({ x: spot.left, y: spot.top });

/**
 * Cogerla y dejarla en otro sitio de los lados de la ventana (de alkimia,
 * `useMascotDrag.ts`). La pulsación es suya hasta que el puntero se mueve unos
 * píxeles (o el dedo la mantiene): entonces es un arrastre, y el clic que lo
 * termina no la abre. Soltada cerca de una esquina, se va a la esquina;
 * lanzada, sigue el lanzamiento.
 *
 * Los fotogramas se escriben directamente en la página mientras dura: Angular
 * solo se entera de que empezó, de adónde mira y de dónde aterrizó.
 */
export class MascotDrag {
  private press: { x: number; y: number; touch: boolean; timer: ReturnType<typeof setTimeout> | null } | null = null;
  private held = false;
  private sim: DragPhysics | null = null;
  /** Dónde estaba en reposo al cogerla (sin `transform`). */
  private origin: Point = { x: 0, y: 0 };
  /** El `transform` que le pone Angular, para devolvérselo. */
  private ownTransform = '';
  private offset: Point = { x: 0, y: 0 };
  private pointer: Point = { x: 0, y: 0 };
  private samples: Sample[] = [];
  private landing: Nest | null = null;
  private frame = 0;
  private swallow = false;
  private wideUntil = 0;
  private glance: ReturnType<typeof setTimeout> | null = null;
  private shown = '';
  private pointerId = -1;

  constructor(private readonly host: DragHost) {}

  /** Si el clic que llega es el final de un arrastre (y no una pulsación). Solo una vez. */
  consumeClick(): boolean {
    const swallow = this.swallow;
    this.swallow = false;
    return swallow;
  }

  get holding(): boolean {
    return this.held || this.sim !== null;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    if (this.press?.timer) clearTimeout(this.press.timer);
    if (this.glance) clearTimeout(this.glance);
  }

  down(event: PointerEvent): void {
    this.swallow = false;
    const button = this.host.button();
    if (!button || !this.host.enabled() || event.button !== 0 || this.holding) return;
    this.origin = { x: button.offsetLeft, y: button.offsetTop };
    this.samples = [];
    this.record(event);
    this.offset = { x: event.clientX - this.origin.x, y: event.clientY - this.origin.y };
    const touch = event.pointerType === 'touch';
    this.press = {
      x: event.clientX,
      y: event.clientY,
      touch,
      timer: touch ? setTimeout(() => this.grab(), TOUCH_HOLD_MS) : null,
    };
    // El puntero se captura al cogerla, no aquí: capturado, el clic iría al
    // botón y no al orbe, y una pulsación normal dejaría de abrirla.
    this.pointerId = event.pointerId;
  }

  move(event: PointerEvent): void {
    const press = this.press;
    if (!press && !this.held) return;
    // Se soltó fuera del botón antes de cogerla: aquello no fue un arrastre.
    if (press && !press.touch && event.buttons === 0) {
      this.up();
      return;
    }
    this.record(event);
    const slop = press?.touch ? TOUCH_SLOP : MOUSE_SLOP;
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > slop) this.grab();
    else if (!press && !this.sim) this.write(this.heldAt());
  }

  up(): void {
    const press = this.press;
    if (press) {
      if (press.timer) clearTimeout(press.timer);
      this.press = null;
      return;
    }
    if (this.held) this.release();
  }

  private record(event: PointerEvent): void {
    this.pointer = { x: event.clientX, y: event.clientY };
    this.samples.push({ x: event.clientX, y: event.clientY, t: performance.now() });
    if (this.samples.length > 8) this.samples.shift();
  }

  /** Dónde la tiene el puntero: por donde se cogió, dentro de la ventana. */
  private heldAt(): Point {
    const viewport = viewportNow();
    return {
      x: Math.min(Math.max(this.pointer.x - this.offset.x, 4), viewport.width - ORB - 4),
      y: Math.min(Math.max(this.pointer.y - this.offset.y, 4), viewport.height - ORB - 4),
    };
  }

  private showLook(gaze: Gaze | null): void {
    const key = gaze ? `${gaze.dx},${gaze.dy}` : '';
    if (key === this.shown) return;
    this.shown = key;
    this.host.look(gaze);
  }

  private grab(): void {
    if (this.press?.timer) clearTimeout(this.press.timer);
    this.press = null;
    if (this.glance) clearTimeout(this.glance);
    const button = this.host.button();
    this.ownTransform = button?.style.transform ?? '';
    try {
      // Así el arrastre sigue aunque el puntero se salga del botón.
      button?.setPointerCapture?.(this.pointerId);
    } catch {
      // El puntero ya no existe (se levantó antes de llegar aquí): no hay nada que seguir.
    }
    this.held = true;
    this.swallow = true;
    this.host.active(true);
    this.wideUntil = performance.now() + WIDE_MS;
    this.showLook({ dx: 0, dy: -2 });
    if (this.host.still()) return;
    cancelAnimationFrame(this.frame);
    this.sim = new DragPhysics(this.origin);
    this.landing = null;
    this.frame = requestAnimationFrame(this.loop(null));
  }

  private release(): void {
    const viewport = viewportNow();
    this.held = false;
    const sim = this.sim;
    if (!sim) {
      // Sin animaciones: directa adonde la dejaron.
      const at = this.heldAt();
      this.land(landingNest({ left: at.x, top: at.y }, { x: 0, y: 0 }, viewport));
      return;
    }
    const velocity = velocityOf(this.samples, performance.now());
    const nest = landingNest({ left: sim.p.x, top: sim.p.y }, velocity, viewport);
    this.landing = nest;
    const wallY = nest.corner === 'bottom' ? 1 : nest.corner === 'top' ? -1 : 0;
    sim.release({ at: toPoint(nestSpot(nest, viewport)), wallX: nest.side === 'right' ? 1 : -1, wallY }, velocity);
  }

  private land(nest: Nest): void {
    const button = this.host.button();
    // El sitio nuevo se publica y el `transform` del arrastre se quita en el
    // mismo fotograma: el botón no da un salto.
    this.host.land(nest);
    if (button) button.style.transform = this.ownTransform;
    this.host.active(false);
    this.showLook({ dx: nest.side === 'right' ? -4 : 4, dy: nest.corner === 'top' ? 2 : 0 });
    this.glance = setTimeout(() => this.showLook(null), GLANCE_MS);
  }

  private write(at: Point, sim?: DragPhysics): void {
    const button = this.host.button();
    if (button) button.style.transform = `translate(${(at.x - this.origin.x).toFixed(1)}px, ${(at.y - this.origin.y).toFixed(1)}px)`;
    const body = this.host.body();
    if (sim && body) {
      body.style.transform = sim.bodyTransform();
      body.style.filter = sim.shadow();
    }
  }

  private step(sim: DragPhysics, seconds: number): void {
    const viewport = viewportNow();
    const corners = CORNERS.map((corner) => toPoint(nestSpot(corner, viewport)));
    let left = seconds;
    while (left > 1e-6) {
      const dt = Math.min(1 / 240, left);
      sim.tick(dt, sim.phase === 'drag' ? DragPhysics.pulled(this.heldAt(), corners) : null);
      left -= dt;
    }
  }

  /** Un fotograma. `last` es la hora del anterior (`null` en el primero: el reloj de rAF no es el de `performance.now` en todas partes). */
  private loop = (last: number | null) => (now: number) => {
    const sim = this.sim;
    if (!sim) return;
    this.step(sim, last === null ? 0 : Math.min(0.034, Math.max(0, (now - last) / 1000)));
    if (sim.phase === 'rest' && this.landing) {
      const nest = this.landing;
      this.landing = null;
      this.land(nest);
    } else if (sim.phase !== 'rest') {
      this.write(sim.p, sim);
      this.showLook(sim.look() ?? (performance.now() < this.wideUntil ? { dx: 0, dy: -2 } : { dx: 0, dy: 0 }));
    }
    const body = this.host.body();
    if (sim.phase === 'rest' && body) {
      // Ya en su sitio: el cuerpo termina de asentarse.
      body.style.transform = sim.bodyTransform();
      body.style.filter = sim.shadow();
    }
    if (sim.quiet && !this.landing) {
      if (body) {
        body.style.transform = '';
        body.style.filter = '';
      }
      this.sim = null;
      return;
    }
    this.frame = requestAnimationFrame(this.loop(now));
  };
}
