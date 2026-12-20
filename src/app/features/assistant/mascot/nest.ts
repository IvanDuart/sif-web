import { ORB, type Spot, type Viewport } from './placement';

/**
 * Dónde descansa la mascota cuando la persona la lleva a otro sitio (de
 * alkimia, `mascotNest.ts`): a un lado de la ventana, a cualquier altura, o en
 * una de las cuatro esquinas. Se recuerda en este navegador y no en la cuenta:
 * un portátil y una pantalla grande piden sitios distintos.
 *
 * Geometría pura: la lee el servicio del nido, el arrastre y las pruebas.
 */
export interface Nest {
  side: 'left' | 'right';
  /** En una esquina: la de arriba o la de abajo de su lado. */
  corner: 'top' | 'bottom' | null;
  /** Fuera de una esquina: a qué altura del lado, de 0 (arriba) a 1 (abajo). */
  frac: number;
}

/** El sitio de siempre: la esquina de abajo a la derecha. */
export const DEFAULT_NEST: Nest = { side: 'right', corner: 'bottom', frac: 1 };

export const NEST_KEY = 'sif-mascota-nido';

/** A partir de este ancho, la ventana es la de un móvil (como `mascot-launcher`). */
const PHONE = 640;
/** Soltada a menos de esto del principio o del final de su lado, se va a la esquina. */
const CORNER_ZONE = 70;
/** Cuánto se proyecta un lanzamiento: posición + velocidad × esto. Un golpe de muñeca la lleva. */
const PROJECT_S = 0.18;
/** Un lanzamiento más rápido que esto cuenta como esto. */
const MAX_SPEED = 2600;

export interface NestBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** La zona de esquina en cada punta de un lado. */
  zone: number;
}

/**
 * Por dónde puede descansar. Los márgenes son los de su esquina de siempre
 * (`mascot-launcher`): 24 px en escritorio; en el móvil, 16 a los lados, la
 * cabecera arriba y la barra de navegación abajo.
 */
export function nestBounds(viewport: Viewport): NestBounds {
  const phone = viewport.width <= PHONE;
  const side = phone ? 16 : 24;
  const minY = phone ? 56 + 16 : 24;
  const maxY = Math.max(minY, viewport.height - ORB - (phone ? 60 + 14 : 24));
  return {
    minX: side,
    maxX: Math.max(side, viewport.width - ORB - side),
    minY,
    maxY,
    zone: Math.min(CORNER_ZONE, (maxY - minY) / 4),
  };
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Dónde queda su esquina de arriba a la izquierda en ese nido. */
export function nestSpot(nest: Nest, viewport: Viewport): Spot {
  const b = nestBounds(viewport);
  const left = nest.side === 'left' ? b.minX : b.maxX;
  if (nest.corner === 'top') return { left, top: b.minY };
  if (nest.corner === 'bottom') return { left, top: b.maxY };
  return { left, top: b.minY + clamp(nest.frac, 0, 1) * (b.maxY - b.minY) };
}

/** Las cuatro esquinas, como nidos. */
export const CORNERS: readonly Nest[] = [
  { side: 'left', corner: 'top', frac: 0 },
  { side: 'left', corner: 'bottom', frac: 1 },
  { side: 'right', corner: 'top', frac: 0 },
  { side: 'right', corner: 'bottom', frac: 1 },
];

/**
 * Dónde aterriza si se suelta en `at` con esa velocidad (px/s): en el lado
 * más cerca de donde la llevaría el lanzamiento, a esa altura, o en la
 * esquina si esa altura cae en su zona.
 */
export function landingNest(at: Spot, velocity: { x: number; y: number }, viewport: Viewport): Nest {
  const b = nestBounds(viewport);
  const speed = Math.hypot(velocity.x, velocity.y);
  const cap = speed > MAX_SPEED ? MAX_SPEED / speed : 1;
  const x = at.left + velocity.x * cap * PROJECT_S;
  const y = clamp(at.top + velocity.y * cap * PROJECT_S, b.minY, b.maxY);
  const side = x + ORB / 2 < viewport.width / 2 ? 'left' : 'right';
  if (y - b.minY < b.zone) return { side, corner: 'top', frac: 0 };
  if (b.maxY - y < b.zone) return { side, corner: 'bottom', frac: 1 };
  return { side, corner: null, frac: b.maxY > b.minY ? (y - b.minY) / (b.maxY - b.minY) : 1 };
}

export const sameNest = (a: Nest, b: Nest): boolean =>
  a.side === b.side && a.corner === b.corner && (a.corner !== null || Math.abs(a.frac - b.frac) < 0.001);

/** En la mitad de arriba: lo que dice se abre por debajo, que por encima no cabe. */
export function nestHigh(nest: Nest, viewport: Viewport): boolean {
  return nestSpot(nest, viewport).top + ORB / 2 < viewport.height / 2;
}

/**
 * Alt + una flecha, con la mascota enfocada: a la esquina de ese lado.
 * Izquierda/derecha conservan su punta (arriba o abajo), arriba/abajo su lado.
 */
export function nestForArrow(nest: Nest, key: string): Nest | null {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return null;
  const side = key === 'ArrowLeft' ? 'left' : key === 'ArrowRight' ? 'right' : nest.side;
  const corner =
    key === 'ArrowUp' ? 'top' : key === 'ArrowDown' ? 'bottom' : (nest.corner ?? (nest.frac < 0.5 ? 'top' : 'bottom'));
  return { side, corner, frac: corner === 'top' ? 0 : 1 };
}

/** Lo guardado, o la esquina de siempre si no hay nada o no se entiende. */
export function parseNest(raw: string | null): Nest {
  try {
    const { side, corner, frac } = (JSON.parse(raw ?? 'null') ?? {}) as Partial<Nest>;
    if (side !== 'left' && side !== 'right') return DEFAULT_NEST;
    return {
      side,
      corner: corner === 'top' || corner === 'bottom' ? corner : null,
      frac: typeof frac === 'number' && Number.isFinite(frac) ? clamp(frac, 0, 1) : 1,
    };
  } catch {
    return DEFAULT_NEST;
  }
}
