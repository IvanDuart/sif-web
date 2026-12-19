import type { SkinId } from './types';

/**
 * Dónde están los ojos de cada skin y de qué color. La esquina superior
 * izquierda de cada ojo (una barra de 17×35) en la caja de dibujo 160×160, y
 * el color de los ojos y de todo lo que se dibuja con ellos.
 */
export interface Face {
  eyes: readonly [readonly [number, number], readonly [number, number]];
  /**
   * El color de los ojos. Blanco sobre los cuerpos oscuros y oscuro sobre los
   * claros (piña, melón, gota): el blanco sobre amarillo o celeste no llegaba
   * a 2:1 de contraste y en el FAB de 56px los ojos se perdían.
   */
  colour: string;
  /** Una seña que la distingue y que lleva siempre puesta, no sólo al sonrojarse. */
  marks?: 'freckles' | 'cheeks';
}

export const FACES: Record<SkinId, Face> = {
  manzana: {
    eyes: [
      [53, 72],
      [90, 72],
    ],
    colour: '#ffffff',
  },
  naranja: {
    eyes: [
      [53, 62],
      [90, 62],
    ],
    colour: '#ffffff',
  },
  pina: {
    eyes: [
      [53, 68],
      [90, 68],
    ],
    colour: '#5a3a06',
  },
  melon: {
    eyes: [
      [53, 66],
      [90, 66],
    ],
    colour: '#2f4a14',
  },
  brocoli: {
    eyes: [
      [53, 76],
      [90, 76],
    ],
    colour: '#ffffff',
  },
  zanahoria: {
    eyes: [
      [53, 62],
      [90, 62],
    ],
    colour: '#ffffff',
    // Nerviosa y pecosa.
    marks: 'freckles',
  },
  semilla: {
    eyes: [
      [53, 86],
      [90, 86],
    ],
    colour: '#ffffff',
    // La cría: los mofletes siempre un poco colorados.
    marks: 'cheeks',
  },
  aguacate: {
    eyes: [
      [53, 80],
      [90, 80],
    ],
    colour: '#ffffff',
  },
  arandano: {
    eyes: [
      [53, 72],
      [90, 72],
    ],
    colour: '#ffffff',
  },
  gota: {
    eyes: [
      [53, 86],
      [90, 86],
    ],
    colour: '#0b3954',
  },
};

/** El tamaño de la barra y su centro, desde su esquina superior izquierda. */
export const EYE_W = 17;
export const EYE_H = 35;
export const EYE_CX = 8.5;
export const EYE_CY = 17.5;

/** 1px del orb de 48px, en unidades del dibujo. */
export const K = 2.5;

/**
 * Un ojo en términos del diseño: `s` (1 = la barra habitual), `x`/`y` hacia
 * dónde mira en px del orb, y cuál de sus tres formas muestra.
 */
export interface EyeState {
  s: number;
  x: number;
  y: number;
  look: 'bar' | 'arch' | 'spiral';
}

export const OPEN: EyeState = { s: 1, x: 0, y: 0, look: 'bar' };
export const SHUT: EyeState = { s: 0.25, x: 0, y: 2, look: 'bar' };
export const ARCH: EyeState = { s: 1, x: 0, y: -1, look: 'arch' };

/** Una pieza de la seña de una cara, en la caja de dibujo 160×160. */
export interface FaceMark {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/**
 * Dónde van las señas, medidas desde los ojos de cada skin para que caigan
 * bajo ellos sea cual sea la fruta: tres pecas debajo y hacia fuera de cada
 * ojo, o un moflete.
 */
export function marksOf(face: Face): readonly FaceMark[] {
  if (!face.marks) return [];
  return face.eyes.flatMap(([left, top], index) => {
    const out = index === 0 ? -1 : 1;
    const cx = left + EYE_CX + out * 6;
    const cy = top + EYE_H + 7;
    if (face.marks === 'cheeks') return [{ cx: cx + out * 4, cy: cy - 2, rx: 8, ry: 4.5 }];
    return [
      { cx: cx - out * 3, cy, rx: 2.4, ry: 2.4 },
      { cx: cx + out * 3, cy: cy - 1, rx: 2.4, ry: 2.4 },
      { cx, cy: cy + 4.5, rx: 2.4, ry: 2.4 },
    ];
  });
}
