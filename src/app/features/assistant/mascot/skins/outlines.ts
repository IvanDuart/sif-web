import type { SkinId } from './types';

/**
 * Las skins como contornos que pueden transformarse unos en otros.
 *
 * Cada dibujo se ilumina igual: su contorno en el color oscuro y una zona
 * iluminada en el color claro recortada a ese contorno. Para transformar una
 * skin en otra, cada contorno se describe igual: su distancia desde un centro
 * en cada uno de `SAMPLES` ángulos. Dos listas así siempre miden lo mismo, y
 * la transformación es aritmética punto a punto.
 */

/** Puntos alrededor de cada contorno: a 62px de ancho, más de uno por píxel de borde. */
export const SAMPLES = 240;

type Inside = (x: number, y: number) => boolean;

interface Drawing {
  /** El centro desde el que se mide el contorno. */
  centre: readonly [number, number];
  inside: Inside;
  /** La zona iluminada, antes de recortarla al contorno. */
  lit: Inside;
  dark: string;
  light: string;
  /** El brillo: [x de la elipse, y, inclinación, x del punto, y, escala]. */
  spot: readonly [number, number, number, number, number, number];
}

export interface Geometry {
  cx: number;
  cy: number;
  body: readonly number[];
  lit: readonly number[];
  dark: string;
  light: string;
  spot: readonly number[];
}

const circle =
  (cx: number, cy: number, r: number): Inside =>
  (x, y) =>
    (x - cx) ** 2 + (y - cy) ** 2 <= r * r;

const ellipse =
  (cx: number, cy: number, rx: number, ry: number): Inside =>
  (x, y) =>
    ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;

const moved =
  (shape: Inside, dx: number, dy: number): Inside =>
  (x, y) =>
    shape(x - dx, y - dy);

/**
 * Una unión blanda: en vez de cruzarse, los círculos se funden, así que el
 * contorno no tiene los pliegues que deja `union` donde dos bordes se cortan.
 */
const blob =
  (...parts: readonly (readonly [number, number, number])[]): Inside =>
  (x, y) =>
    parts.reduce((field, [cx, cy, r]) => {
      const distance = (x - cx) ** 2 + (y - cy) ** 2;
      return field + (distance === 0 ? Infinity : (r * r) / distance);
    }, 0) >= 1;

/**
 * Un cono redondeado: en cada altura, un disco cuyo radio va del de arriba al
 * de abajo. Fuera del tramo se queda el disco extremo, así que los dos
 * extremos salen redondeados y el borde no tiene escalones.
 *
 * Sirve para lo que `blob` hacía mal: la zanahoria. Sumar cinco metaballs
 * hinchaba la suma en el centro (`r²/d²` de cada círculo se suma a la de los
 * vecinos), la cintura engordaba y la raíz parecía una patata.
 */
const cone =
  (
    cx: number,
    yTop: number,
    rTop: number,
    yBot: number,
    rBot: number,
    /** Cómo crece el radio a lo largo del tramo: recto, o abombado si `< 1`. */
    bulge = 1,
  ): Inside =>
  (x, y) => {
    const span = yBot - yTop;
    const t = Math.max(0, Math.min(1, (y - yTop) / span));
    const r = rTop + (rBot - rTop) * t ** bulge;
    const cy = yTop + t * span;
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
  };

const without =
  (shape: Inside, ...holes: Inside[]): Inside =>
  (x, y) =>
    shape(x, y) && !holes.some((hole) => hole(x, y));

/**
 * Manzana: dos hombros anchos sobre un cuerpo que se estrecha al bajar, con
 * el hoyo de arriba del que sale el tallo y la muesca de abajo que le deja
 * dos pies. Sin ese hoyo y esa muesca el contorno es el de un tomate.
 */
const APPLE = without(
  blob([58, 86, 30], [102, 86, 30], [80, 108, 32]),
  circle(80, 26, 22),
  circle(80, 158, 17),
);

/** Naranja: una esfera (el rabillo y la hoja son detalle). */
const ORANGE = circle(80, 86, 58);

/** Piña redonda: una elipse algo más estilizada que la esfera (el penacho y el enrejado son detalle). */
const PINEAPPLE = ellipse(80, 92, 47, 52);

/** Melón: algo más ancho que alto (el rabillo y las rayas son detalle). */
const MELON = ellipse(80, 90, 58, 50);

/**
 * Brócoli: la mata de cogollos sobre un tallo estrecho (el tallo es detalle).
 *
 * Los bultos tienen que quedar **separados** para que el borde salga festoneado:
 * juntos se funden en una bola y lo que se ve es un árbol. De ahí que la corona
 * sea ancha, el cuerpo de abajo estrecho, y entre bulto y bulto haya más
 * distancia que radio.
 */
const BROCCOLI = blob([80, 112, 22], [40, 86, 19], [56, 56, 20], [80, 46, 20], [104, 56, 20], [120, 86, 19]);

/**
 * Zanahoria: un cono continuo, ancho de hombros y estrechado hasta la punta,
 * como la raíz. Con un solo cono el borde baja en línea recta y no hay cintura
 * que abulte (el penacho es detalle).
 */
const CARROT = cone(80, 68, 42, 130, 14);

/** El brillo de la zanahoria, el mismo cono desplazado a la luz. */
const CARROT_LIT = cone(75, 65, 33, 124, 10);

/** Semilla: una gota, estrecha arriba y llena abajo (el brote es detalle). */
const SEED = blob([80, 66, 22], [80, 102, 40]);

/**
 * Aguacate entero: estrecho arriba y lleno abajo, con los flancos casi rectos
 * entre una cabeza pequeña y un culo ancho. Antes eran tres `blob` sumados y
 * pasaba lo de la zanahoria: la suma hinchaba el centro, el contorno llenaba
 * la caja entera y se leía como una bola, no como un aguacate.
 */
const AVOCADO = cone(80, 56, 30, 108, 45, 0.9);
const AVOCADO_LIT = cone(75, 52, 22, 102, 35, 0.9);

/** Arándano: una baya casi redonda, con la coronita estrellada de detalle. */
const BLUEBERRY = ellipse(80, 90, 50, 46);

/**
 * Gota de agua: un pico de verdad arriba y una panza redonda abajo. El radio
 * crece abombado (`bulge < 1`), así que los flancos salen curvos como los de
 * una gota y no rectos como los de un cucurucho. Con tres `blob` era un
 * círculo, y el pico que se pintaba encima quedaba dentro del propio cuerpo.
 */
const DROP = cone(80, 30, 1.5, 106, 46, 0.55);
const DROP_LIT = cone(75, 36, 1, 100, 36, 0.55);

const DRAWINGS: Record<SkinId, Drawing> = {
  manzana: {
    centre: [80, 92],
    inside: APPLE,
    lit: moved(APPLE, -7, -10),
    dark: '#a82f36',
    light: '#d04048',
    spot: [56, 66, -30, 44, 76, 1],
  },
  naranja: {
    centre: [80, 86],
    inside: ORANGE,
    lit: moved(ORANGE, -11, -15),
    dark: '#d9701a',
    light: '#f3901f',
    spot: [48, 50, -30, 38, 68, 1],
  },
  pina: {
    centre: [80, 92],
    inside: PINEAPPLE,
    lit: ellipse(74, 86, 38, 43),
    dark: '#c8921c',
    light: '#edb63a',
    spot: [48, 60, -30, 38, 78, 1],
  },
  melon: {
    centre: [80, 90],
    inside: MELON,
    lit: moved(MELON, -10, -13),
    dark: '#6f9a3a',
    light: '#9bc45f',
    spot: [46, 58, -30, 36, 76, 1],
  },
  brocoli: {
    centre: [80, 88],
    inside: BROCCOLI,
    lit: moved(BROCCOLI, -9, -12),
    dark: '#36713a',
    light: '#54954d',
    spot: [50, 50, -30, 40, 70, 1],
  },
  zanahoria: {
    centre: [80, 86],
    inside: CARROT,
    lit: CARROT_LIT,
    dark: '#cf5f18',
    light: '#ef8726',
    spot: [44, 52, -30, 38, 62, 1],
  },
  semilla: {
    centre: [80, 96],
    inside: SEED,
    lit: moved(SEED, -9, -12),
    dark: '#8a6334',
    light: '#b1854c',
    spot: [44, 54, -30, 38, 84, 1],
  },
  aguacate: {
    centre: [80, 90],
    inside: AVOCADO,
    lit: AVOCADO_LIT,
    // Verde oliva oscuro: la piel de un aguacate maduro, no el verde del
    // brócoli, que con la misma silueta redonda los confundía.
    dark: '#30501f',
    light: '#527c2e',
    spot: [64, 48, -40, 54, 70, 0.9],
  },
  arandano: {
    centre: [80, 90],
    inside: BLUEBERRY,
    lit: moved(BLUEBERRY, -6, -6),
    dark: '#3f4c96',
    light: '#5b6abf',
    spot: [46, 54, -30, 36, 72, 1],
  },
  gota: {
    centre: [80, 90],
    inside: DROP,
    lit: DROP_LIT,
    dark: '#1680c4',
    light: '#4cc0f0',
    // El brillo sube por el flanco hacia el pico, como la luz en el agua.
    spot: [70, 66, -62, 58, 104, 0.9],
  },
};

/** Distancia de (cx, cy) a donde termina la forma por cada rayo. */
function measure(shape: Inside, cx: number, cy: number): number[] {
  return Array.from({ length: SAMPLES }, (_, index) => {
    const angle = (index / SAMPLES) * 2 * Math.PI;
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    const at = (r: number) => shape(cx + r * ux, cy + r * uy);
    let r = 120;
    while (r > 0 && !at(r)) r -= 1;
    let [low, high] = [r, r + 1];
    for (let step = 0; step < 12; step += 1) {
      const middle = (low + high) / 2;
      if (at(middle)) low = middle;
      else high = middle;
    }
    return low;
  });
}

const measured = new Map<SkinId, Geometry>();

export function geometryOf(id: SkinId): Geometry {
  let geometry = measured.get(id);
  if (!geometry) {
    const drawing = DRAWINGS[id];
    const [cx, cy] = drawing.centre;
    geometry = {
      cx,
      cy,
      body: measure(drawing.inside, cx, cy),
      lit: measure(drawing.lit, cx, cy),
      dark: drawing.dark,
      light: drawing.light,
      spot: drawing.spot,
    };
    measured.set(id, geometry);
  }
  return geometry;
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function mixColour(a: string, b: string, t: number): string {
  const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const [from, to] = [channels(a), channels(b)];
  return `#${from
    .map((value, index) =>
      Math.round(mix(value, to[index], t))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** `t` del camino de un contorno (y sus colores, luz y brillo) a otro. */
export function mixGeometry(a: Geometry, b: Geometry, t: number): Geometry {
  return {
    cx: mix(a.cx, b.cx, t),
    cy: mix(a.cy, b.cy, t),
    body: a.body.map((r, index) => mix(r, b.body[index], t)),
    lit: a.lit.map((r, index) => mix(r, b.lit[index], t)),
    dark: mixColour(a.dark, b.dark, t),
    light: mixColour(a.light, b.light, t),
    spot: a.spot.map((value, index) => mix(value, b.spot[index], t)),
  };
}

/** El camino cerrado que pasa por los puntos de un contorno. */
export function outlinePath(cx: number, cy: number, radii: readonly number[]): string {
  const points = radii.map((r, index) => {
    const angle = (index / radii.length) * 2 * Math.PI;
    return `${(cx + r * Math.cos(angle)).toFixed(2)} ${(cy + r * Math.sin(angle)).toFixed(2)}`;
  });
  return `M${points.join('L')}Z`;
}

/**
 * Las orejas de gato, clavadas en el contorno en vez de colocadas a ojo.
 *
 * El problema de ponerlas con px desde el borde de la caja era que el cuerpo
 * no llega al borde de la caja, y lo que llega cambia con la skin: la oreja
 * flotaba sobre la manzana y se metía en el penacho de la piña. Aquí se mide
 * el contorno en el ángulo de cada oreja y se apoya la oreja ahí, con la base
 * hundida en el cuerpo y la punta hacia fuera por la normal. Como sale de la
 * geometría, también acompaña a la transformación de una skin en otra.
 */

/** El ángulo de cada oreja desde arriba: fuera del tallo y del penacho. */
const EAR_SPREAD = 0.66;
/** Lo que la punta se abre más que la base. */
const EAR_LEAN = 0.1;
/** Base, alto y hundimiento, como fracción del radio del cuerpo ahí. */
const EAR_HALF = 0.26;
const EAR_RISE = 0.5;
const EAR_SINK = 0.13;

/** El radio del contorno en un ángulo cualquiera, entre muestra y muestra. */
function radiusAt(radii: readonly number[], angle: number): number {
  const turn = (((angle / (2 * Math.PI)) % 1) + 1) % 1;
  const at = turn * radii.length;
  const low = Math.floor(at);
  return mix(radii[low % radii.length], radii[(low + 1) % radii.length], at - low);
}

export interface Ear {
  /** El triángulo de fuera, del color del cuerpo. */
  outer: string;
  /** El triángulo de dentro, rosa. */
  inner: string;
}

export function earsOf(geometry: Geometry): readonly Ear[] {
  return [-1, 1].map((side) => {
    const angle = -Math.PI / 2 + side * EAR_SPREAD;
    const radius = radiusAt(geometry.body, angle);
    // Las esquinas de la base tienen que quedar dentro del cuerpo. En una
    // cabeza ancha basta con el hundimiento de siempre; en una estrecha y muy
    // curvada (el aguacate) el borde cae enseguida y las esquinas asomarían
    // por fuera, así que se hunde un poco más hasta que entren.
    let ear = earAt(geometry, side, angle, radius, EAR_SINK);
    for (let sink = EAR_SINK + 0.03; !ear.seated && sink <= 0.4; sink += 0.03) {
      ear = earAt(geometry, side, angle, radius, sink);
    }
    return { outer: ear.outer, inner: ear.inner };
  });
}

/** `true` si el punto cae dentro del contorno medido. */
function insideBody(geometry: Geometry, x: number, y: number): boolean {
  const angle = Math.atan2(y - geometry.cy, x - geometry.cx);
  return Math.hypot(x - geometry.cx, y - geometry.cy) < radiusAt(geometry.body, angle) - 0.5;
}

function earAt(
  geometry: Geometry,
  side: number,
  angle: number,
  radius: number,
  sink: number,
): Ear & { seated: boolean } {
  const [nx, ny] = [Math.cos(angle), Math.sin(angle)];
  // La base se apoya en el contorno y se hunde un poco bajo él.
  const bx = geometry.cx + radius * (1 - sink) * nx;
  const by = geometry.cy + radius * (1 - sink) * ny;
  // La punta se inclina hacia fuera, no recta hacia arriba.
  const lean = angle + side * EAR_LEAN;
  const [ux, uy] = [Math.cos(lean), Math.sin(lean)];
  const [tx, ty] = [-uy, ux];
  // La punta sale lo mismo por encima del borde, se hunda lo que se hunda.
  const rise = radius * (EAR_RISE + sink - EAR_SINK);
  const half = radius * EAR_HALF;

  const at = (along: number, across: number) =>
    [bx + ux * rise * along + tx * across, by + uy * rise * along + ty * across] as const;
  const point = (along: number, across: number) => {
    const [x, y] = at(along, across);
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  };
  const triangle = (from: number, to: number, width: number) =>
    `M${point(from, -width)}L${point(to, 0)}L${point(from, width)}Z`;

  return {
    outer: triangle(0, 1, half),
    inner: triangle(0.28, 0.72, half * 0.48),
    seated: [at(0, -half), at(0, half)].every(([x, y]) => insideBody(geometry, x, y)),
  };
}

/**
 * Los extremos horizontales del cuerpo a una altura dada.
 *
 * El contorno son radios desde el centro, así que no hay vértices «a esa
 * altura»: se toman los que caen dentro de una tolerancia y, si la línea pasa
 * por una zona muy curvada, se amplía hasta encontrar dos. Siempre sale de la
 * geometría medida, así que sigue también a la transformación de una skin en
 * otra.
 */
function spanAtY(geometry: Geometry, y: number): [number, number] {
  const points = geometry.body.map((radius, index) => {
    const angle = (index / geometry.body.length) * 2 * Math.PI;
    return [geometry.cx + radius * Math.cos(angle), geometry.cy + radius * Math.sin(angle)] as const;
  });
  for (let tolerance = 3; tolerance <= 24; tolerance += 3) {
    const near = points.filter(([, py]) => Math.abs(py - y) <= tolerance);
    if (near.length >= 2) {
      return [Math.min(...near.map(([px]) => px)), Math.max(...near.map(([px]) => px))];
    }
  }
  // Cerca de un extremo (la coronilla, la punta) apenas hay vértices: se mide
  // el radio del contorno justo hacia los lados.
  return [geometry.cx - radiusAt(geometry.body, Math.PI), geometry.cx + radiusAt(geometry.body, 0)];
}

/** Dónde va el gorro de chef de cada skin: apoyado en su coronilla y a su escala. */
export interface ChefHat {
  /** `translate(...) scale(...)`, con la base del gorro en `(0, 0)`. */
  transform: string;
}

export function chefOf(geometry: Geometry): ChefHat {
  const topY = geometry.cy - radiusAt(geometry.body, -Math.PI / 2);
  const [leftX, rightX] = spanAtY(geometry, topY + 12);
  const width = Math.max(32, rightX - leftX);
  const scale = Math.min(1.05, Math.max(0.7, width / 60));
  return {
    transform: `translate(${geometry.cx.toFixed(2)} ${(topY + 3).toFixed(2)}) scale(${scale.toFixed(3)})`,
  };
}

/** La cinta métrica de la frente: la curva y sus cinco marcas. */
export interface MeasuringTape {
  /** La curva que abraza el contorno, de flanco a flanco. */
  d: string;
  /** Cinco rayitas verticales repartidas sobre esa misma curva. */
  ticks: readonly string[];
}

export function tapeOf(geometry: Geometry, eyeTop: number): MeasuringTape {
  const topY = geometry.cy - radiusAt(geometry.body, -Math.PI / 2);
  const yEdge = Math.max(topY + 11, eyeTop - 9);
  const [leftX, rightX] = spanAtY(geometry, yEdge);
  const x1 = leftX - 2.5;
  const x2 = rightX + 2.5;
  const midX = (x1 + x2) / 2;
  const ctrlY = yEdge - Math.max(6, (x2 - x1) * 0.11);
  const d = `M${x1.toFixed(1)} ${yEdge.toFixed(1)} Q${midX.toFixed(1)} ${ctrlY.toFixed(1)} ${x2.toFixed(1)} ${yEdge.toFixed(1)}`;
  const ticks = [0.18, 0.34, 0.5, 0.66, 0.82].map((t) => {
    // Punto de la curva cuadrática de Bézier: la marca queda justo encima.
    const x = (1 - t) ** 2 * x1 + 2 * (1 - t) * t * midX + t ** 2 * x2;
    const y = (1 - t) ** 2 * yEdge + 2 * (1 - t) * t * ctrlY + t ** 2 * yEdge;
    return `M${x.toFixed(1)} ${(y - 3).toFixed(1)} V${(y + 3).toFixed(1)}`;
  });
  return { d, ticks };
}

/**
 * La flor, prendida en el contorno de cada skin como las orejas.
 *
 * Iba en un punto fijo de la caja (`translate(104 36)`): sobre la manzana caía
 * bien, pero flotaba en el aire junto a la zanahoria y se hundía en el cuerpo
 * del aguacate. Aquí se mide el contorno arriba a la derecha —fuera del tallo
 * y del penacho— y el centro de la flor se apoya justo en el borde.
 */
const FLOWER_ANGLE = -Math.PI / 2 + 0.78;

export function flowerOf(geometry: Geometry): { transform: string } {
  const radius = radiusAt(geometry.body, FLOWER_ANGLE);
  const x = geometry.cx + radius * 0.96 * Math.cos(FLOWER_ANGLE);
  const y = geometry.cy + radius * 0.96 * Math.sin(FLOWER_ANGLE);
  return { transform: `translate(${x.toFixed(2)} ${y.toFixed(2)})` };
}
