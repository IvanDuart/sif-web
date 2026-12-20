import { ORB } from './placement';

/**
 * La física de arrastrar a la mascota (de alkimia, `mascotDragPhysics.ts`,
 * ya afinada allí: poco elástica, con un pequeño rebote contra la pared).
 * Números en, números fuera: `MascotDrag` lee el puntero, da los pasos y
 * escribe el resultado en la página.
 *
 * - Cogida: sigue al puntero con un muelle rígido, casi crítico (un pelín de
 *   retraso, para que pese); las esquinas la atraen cuando se acerca; se
 *   balancea como un péndulo colgado de donde se cogió y se estira con la
 *   velocidad.
 * - Soltada: vuela a su nido con la velocidad que llevaba, choca con la pared,
 *   se aplasta contra ella y rebota un poco.
 */

export interface Point {
  x: number;
  y: number;
}

class Spring {
  x: number;
  v = 0;
  constructor(x: number) {
    this.x = x;
  }
  step(to: number, k: number, zeta: number, dt: number): void {
    this.v += (k * (to - this.x) - 2 * zeta * Math.sqrt(k) * this.v) * dt;
    this.x += this.v * dt;
  }
  rests(at: number): boolean {
    return Math.abs(this.x - at) < 0.002 && Math.abs(this.v) < 0.02;
  }
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** A menos de esto de una esquina, la esquina tira de ella. */
const MAGNET = 60;
/** De la velocidad con la que choca, la que conserva al rebotar. */
const RESTITUTION = 0.14;

export interface FlightGoal {
  at: Point;
  /** Hacia dónde quedan las paredes: +1 derecha/abajo, -1 izquierda/arriba. `y` solo en una esquina. */
  wallX: 1 | -1;
  wallY: 1 | -1 | 0;
}

export class DragPhysics {
  p: Point;
  v: Point = { x: 0, y: 0 };
  phase: 'drag' | 'fly' | 'rest' = 'drag';
  private goal: FlightGoal | null = null;
  private tilt = new Spring(0);
  private stretch = new Spring(0);
  private sx = new Spring(1);
  private sy = new Spring(1);
  private lift = new Spring(0);
  private angle = 0;
  /** Contra qué pared se aplasta (el aplastamiento deja quieto ese lado). */
  private against = { x: 0, y: 0 };
  private settledFor = 0;

  constructor(at: Point) {
    this.p = { ...at };
    // La anticipación: se encoge un instante antes de subir hacia el puntero.
    this.sy.v -= 1.8;
    this.sx.v += 1.4;
  }

  /** Adónde tira de ella el puntero, y una esquina si está cerca. */
  static pulled(to: Point, corners: readonly Point[]): Point {
    let target = to;
    for (const corner of corners) {
      const distance = Math.hypot(target.x - corner.x, target.y - corner.y);
      if (distance < MAGNET) {
        const strength = 0.4 * (1 - distance / MAGNET) ** 2;
        target = { x: target.x + (corner.x - target.x) * strength, y: target.y + (corner.y - target.y) * strength };
      }
    }
    return target;
  }

  /** La sueltan: va a `goal` con la velocidad que llevaba, mezclada con la del puntero (que es la intención). */
  release(goal: FlightGoal, pointer: Point): void {
    this.goal = goal;
    this.phase = 'fly';
    this.v = { x: this.v.x * 0.6 + pointer.x * 0.4, y: this.v.y * 0.6 + pointer.y * 0.4 };
  }

  /** Un paso. Cogida, `towards` es adónde la quiere el puntero. */
  tick(dt: number, towards: Point | null): void {
    if (this.phase === 'drag' && towards) this.follow(towards, dt);
    else if (this.phase === 'fly' && this.goal) this.fly(this.goal, dt);
    this.shape(dt);
  }

  private follow(to: Point, dt: number): void {
    const k = 1100;
    const c = 2 * 0.95 * Math.sqrt(k);
    this.v.x += (k * (to.x - this.p.x) - c * this.v.x) * dt;
    this.v.y += (k * (to.y - this.p.y) - c * this.v.y) * dt;
    this.p.x += this.v.x * dt;
    this.p.y += this.v.y * dt;
  }

  private fly(goal: FlightGoal, dt: number): void {
    const corner = goal.wallY !== 0;
    const kx = 130;
    const ky = corner ? 130 : 95;
    this.v.x += (kx * (goal.at.x - this.p.x) - 2 * 0.75 * Math.sqrt(kx) * this.v.x) * dt;
    this.v.y += (ky * (goal.at.y - this.p.y) - 2 * (corner ? 0.75 : 0.8) * Math.sqrt(ky) * this.v.y) * dt;
    this.p.x += this.v.x * dt;
    this.p.y += this.v.y * dt;
    if ((this.p.x - goal.at.x) * goal.wallX > 0) {
      this.p.x = goal.at.x;
      this.hit('x', goal.wallX, Math.abs(this.v.x));
      this.v.x = Math.abs(this.v.x) * RESTITUTION < 30 ? 0 : -this.v.x * RESTITUTION;
    }
    if (corner && (this.p.y - goal.at.y) * goal.wallY > 0) {
      this.p.y = goal.at.y;
      this.hit('y', goal.wallY === 1 ? 1 : -1, Math.abs(this.v.y));
      this.v.y = Math.abs(this.v.y) * RESTITUTION < 30 ? 0 : -this.v.y * RESTITUTION;
    }
    const still = Math.hypot(this.v.x, this.v.y) < 6 && Math.hypot(goal.at.x - this.p.x, goal.at.y - this.p.y) < 0.6;
    this.settledFor = still ? this.settledFor + dt : 0;
    if (this.settledFor > 0.06) {
      this.p = { ...goal.at };
      this.v = { x: 0, y: 0 };
      this.phase = 'rest';
    }
  }

  /** Se aplasta contra la pared según lo fuerte que choca. */
  private hit(wall: 'x' | 'y', towards: 1 | -1, speed: number): void {
    const strength = clamp(speed / 1400, 0, 1);
    if (strength < 0.08) return;
    const [flat, wide] = wall === 'x' ? [this.sx, this.sy] : [this.sy, this.sx];
    flat.v -= 7 * strength;
    wide.v += 5.5 * strength;
    this.against[wall] = towards;
  }

  private shape(dt: number): void {
    const moving = this.phase !== 'rest';
    const speed = Math.hypot(this.v.x, this.v.y);
    if (speed > 40) this.angle = (Math.atan2(this.v.y, this.v.x) * 180) / Math.PI;
    const swing = this.phase === 'drag' ? 0.016 : 0.009;
    this.tilt.step(moving ? clamp(this.v.x * swing, -18, 18) : 0, 260, 0.65, dt);
    this.stretch.step(moving ? clamp(speed / 7000, 0, 0.07) : 0, 500, 0.9, dt);
    this.sx.step(1, 520, 0.42, dt);
    this.sy.step(1, 520, 0.42, dt);
    this.lift.step(this.phase === 'drag' ? 1 : 0, 380, this.phase === 'drag' ? 0.8 : 0.9, dt);
    if (this.sx.rests(1)) this.against.x = 0;
    if (this.sy.rests(1)) this.against.y = 0;
  }

  /** Ha aterrizado y ya no se le mueve nada. */
  get quiet(): boolean {
    return (
      this.phase === 'rest' &&
      this.sx.rests(1) &&
      this.sy.rests(1) &&
      Math.abs(this.tilt.x) < 0.05 &&
      Math.abs(this.stretch.x) < 0.001 &&
      Math.abs(this.lift.x) < 0.002
    );
  }

  /** Adónde mira mientras se mueve deprisa: hacia donde va (en las unidades de la mirada del orbe, ±4 y ±3). */
  look(): { dx: number; dy: number } | null {
    const speed = Math.hypot(this.v.x, this.v.y);
    if (speed < 60) return null;
    return { dx: Math.round((this.v.x / speed) * 4), dy: Math.round((this.v.y / speed) * 3) };
  }

  /** El cuerpo: levantado (más grande, más arriba), balanceándose, estirado en su camino, aplastado contra la pared. */
  bodyTransform(): string {
    const lift = this.lift.x;
    const scale = 1 + 0.12 * lift;
    const e = this.stretch.x;
    const ox = this.against.x * (1 - this.sx.x) * (ORB / 2) * scale;
    const oy = this.against.y * (1 - this.sy.x) * (ORB / 2) * scale - 6 * lift;
    const a = this.angle;
    return (
      `translate(${ox.toFixed(2)}px, ${oy.toFixed(2)}px) rotate(${this.tilt.x.toFixed(2)}deg) ` +
      `rotate(${a.toFixed(1)}deg) scale(${(1 + e).toFixed(4)}, ${(1 / (1 + e)).toFixed(4)}) rotate(${(-a).toFixed(1)}deg) ` +
      `scale(${(scale * this.sx.x).toFixed(4)}, ${(scale * this.sy.x).toFixed(4)})`
    );
  }

  /** La sombra que echa cogida: más abajo y más suave cuanto más alto; ninguna en reposo. */
  shadow(): string {
    const l = clamp(this.lift.x, 0, 1.2);
    if (l < 0.01) return '';
    return `drop-shadow(0 ${(14 * l).toFixed(1)}px ${(12 * l).toFixed(1)}px rgb(31 29 26 / ${(0.28 * l).toFixed(3)}))`;
  }
}
