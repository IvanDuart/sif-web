import { ORB, restingSpot } from './placement';
import {
  DEFAULT_NEST,
  landingNest,
  nestBounds,
  nestForArrow,
  nestHigh,
  nestSpot,
  parseNest,
  sameNest,
  type Nest,
} from './nest';

describe('el nido de la mascota', () => {
  const desk = { width: 1200, height: 800 };
  const phone = { width: 390, height: 800 };

  it('la esquina de siempre es la misma que su reposo de siempre en escritorio', () => {
    expect(nestSpot(DEFAULT_NEST, desk)).toEqual(restingSpot(desk));
  });

  it('en el móvil deja sitio a la cabecera y a la barra de navegación', () => {
    const b = nestBounds(phone);
    expect(b.minX).toBe(16);
    expect(b.minY).toBe(72);
    expect(b.maxY).toBe(800 - ORB - 74);
  });

  it('a media altura, entre las dos esquinas de su lado', () => {
    const b = nestBounds(desk);
    const spot = nestSpot({ side: 'left', corner: null, frac: 0.5 }, desk);
    expect(spot.left).toBe(b.minX);
    expect(spot.top).toBe(b.minY + (b.maxY - b.minY) / 2);
  });

  describe('dónde aterriza', () => {
    const still = { x: 0, y: 0 };

    it('en el lado más cercano, a la altura a la que se soltó', () => {
      const nest = landingNest({ left: 300, top: 400 }, still, desk);
      expect(nest.side).toBe('left');
      expect(nest.corner).toBeNull();
      expect(nest.frac).toBeCloseTo((400 - 24) / (800 - ORB - 24 - 24), 3);
    });

    it('cerca de arriba o de abajo, en la esquina', () => {
      expect(landingNest({ left: 1000, top: 40 }, still, desk)).toEqual({ side: 'right', corner: 'top', frac: 0 });
      expect(landingNest({ left: 100, top: 700 }, still, desk)).toEqual({ side: 'left', corner: 'bottom', frac: 1 });
    });

    it('lanzada, sigue el lanzamiento: desde la derecha hacia la izquierda cruza', () => {
      expect(landingNest({ left: 700, top: 400 }, { x: -2000, y: 0 }, desk).side).toBe('left');
    });

    it('un lanzamiento muy fuerte no la lleva más lejos que uno fuerte', () => {
      const strong = landingNest({ left: 600, top: 300 }, { x: 0, y: 2600 }, desk);
      const wild = landingNest({ left: 600, top: 300 }, { x: 0, y: 26000 }, desk);
      expect(wild).toEqual(strong);
    });
  });

  it('en la mitad de arriba, lo que dice se abre por debajo', () => {
    expect(nestHigh({ side: 'right', corner: 'top', frac: 0 }, desk)).toBeTrue();
    expect(nestHigh(DEFAULT_NEST, desk)).toBeFalse();
  });

  describe('con el teclado (Alt + flecha)', () => {
    const middle: Nest = { side: 'right', corner: null, frac: 0.3 };

    it('izquierda y derecha cambian de lado y conservan la punta', () => {
      expect(nestForArrow(DEFAULT_NEST, 'ArrowLeft')).toEqual({ side: 'left', corner: 'bottom', frac: 1 });
      expect(nestForArrow(middle, 'ArrowLeft')).toEqual({ side: 'left', corner: 'top', frac: 0 });
    });

    it('arriba y abajo van a la esquina de su lado', () => {
      expect(nestForArrow(DEFAULT_NEST, 'ArrowUp')).toEqual({ side: 'right', corner: 'top', frac: 0 });
    });

    it('otra tecla no la mueve', () => {
      expect(nestForArrow(DEFAULT_NEST, 'Enter')).toBeNull();
    });
  });

  it('lo guardado se lee con cuidado: lo que no se entiende es la esquina de siempre', () => {
    expect(parseNest(null)).toEqual(DEFAULT_NEST);
    expect(parseNest('{')).toEqual(DEFAULT_NEST);
    expect(parseNest('{"side":"arriba"}')).toEqual(DEFAULT_NEST);
    expect(parseNest('{"side":"left","corner":"x","frac":7}')).toEqual({ side: 'left', corner: null, frac: 1 });
  });

  it('dos nidos son el mismo si están en la misma esquina, se guarde la altura que se guarde', () => {
    expect(sameNest({ side: 'right', corner: 'bottom', frac: 0.2 }, DEFAULT_NEST)).toBeTrue();
    expect(sameNest({ side: 'right', corner: null, frac: 0.2 }, { side: 'right', corner: null, frac: 0.5 })).toBeFalse();
  });
});
