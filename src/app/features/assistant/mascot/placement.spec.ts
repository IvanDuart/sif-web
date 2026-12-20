import {
  ORB,
  gazeToward,
  lookSide,
  orbBeside,
  overlapsBar,
  restingLift,
  restingSpot,
  travelFrom,
  type Box,
} from './placement';

describe('colocación de la mascota', () => {
  const viewport = { width: 1200, height: 800 };
  const field = (over: Partial<Box> = {}): Box => ({ left: 500, top: 400, width: 200, height: 40, ...over });

  it('se pone a la izquierda del campo, que es donde menos tapa', () => {
    const spot = orbBeside(field(), viewport);
    expect(spot.left).toBe(500 - 14 - ORB);
    // Centrada en el campo.
    expect(spot.top).toBe(400 + 20 - ORB / 2);
  });

  it('si a la izquierda no cabe, se pasa a la derecha', () => {
    const spot = orbBeside(field({ left: 10 }), viewport);
    expect(spot.left).toBe(10 + 200 + 14);
  });

  it('nunca se sale de la ventana', () => {
    const pegado = orbBeside(field({ left: 1190, width: 10 }), viewport);
    expect(pegado.left).toBeLessThanOrEqual(viewport.width - ORB - 8);
    const arriba = orbBeside(field({ top: -50 }), viewport);
    expect(arriba.top).toBeGreaterThanOrEqual(8);
  });

  it('un área de texto se atiende por su primera línea, no por su mitad', () => {
    const alto = orbBeside(field({ top: 200, height: 300 }), viewport);
    const bajo = orbBeside(field({ top: 200, height: 40 }), viewport);
    // En un campo de diez líneas, la mitad cae muy por debajo de donde se escribe.
    expect(alto.top).toBeLessThan(200 + 300 / 2);
    expect(bajo.top).toBe(200 + 20 - ORB / 2);
  });

  it('no se queda encima de un aviso: se sube por encima', () => {
    const aviso: Box = { left: 400, top: 380, width: 400, height: 60 };
    const spot = orbBeside(field(), viewport, [aviso]);
    expect(spot.top + ORB).toBeLessThanOrEqual(aviso.top);
  });

  it('si por encima del aviso no cabe, se va por debajo', () => {
    const aviso: Box = { left: 400, top: 0, width: 400, height: 90 };
    const spot = orbBeside(field({ top: 40, height: 40 }), viewport, [aviso]);
    expect(spot.top).toBeGreaterThanOrEqual(aviso.top + aviso.height);
  });

  it('lo que no estorba no la mueve', () => {
    const lejos: Box = { left: 0, top: 0, width: 50, height: 50 };
    expect(orbBeside(field(), viewport, [lejos])).toEqual(orbBeside(field(), viewport));
  });

  it('el viaje se cuenta desde su esquina de siempre', () => {
    const rest = restingSpot(viewport);
    expect(rest).toEqual({ left: 1200 - 24 - ORB, top: 800 - 24 - ORB });
    expect(travelFrom(rest, viewport)).toEqual({ x: 0, y: 0 });
    expect(travelFrom({ left: rest.left - 100, top: rest.top - 50 }, viewport)).toEqual({ x: -100, y: -50 });
  });

  it('mira a la derecha cuando se coloca a la izquierda del campo', () => {
    const box = field();
    expect(lookSide(orbBeside(box, viewport), box)).toBe(1);
  });

  it('mira a la izquierda cuando se coloca a la derecha del campo', () => {
    const box = field({ left: 10 });
    expect(lookSide(orbBeside(box, viewport), box)).toBe(-1);
  });

  it('detecta cuándo el campo activo cae debajo de la barra', () => {
    const bar = { width: 400, height: 200 };
    const under = { left: 900, top: 760, width: 200, height: 30 };
    const above = { left: 900, top: 200, width: 200, height: 30 };
    const leftOfBar = { left: 100, top: 760, width: 200, height: 30 };

    expect(overlapsBar(under, bar, viewport)).toBeTrue();
    expect(overlapsBar(above, bar, viewport)).toBeFalse();
    expect(overlapsBar(leftOfBar, bar, viewport)).toBeFalse();
  });

  it('con la mascota a la izquierda, la barra tapa lo de la izquierda y no lo de la derecha', () => {
    const bar = { width: 560, height: 300 };
    const bottomLeft = { left: 100, top: 760, width: 200, height: 30 };
    const bottomRight = { left: 900, top: 760, width: 200, height: 30 };
    expect(overlapsBar(bottomLeft, bar, viewport, 'left')).toBeTrue();
    expect(overlapsBar(bottomRight, bar, viewport, 'left')).toBeFalse();
  });

  it('mira hacia el centro de la primera línea del campo, con un vector corto', () => {
    const spot = { left: 200, top: 400 };
    const right = gazeToward(spot, { left: 500, top: 380, width: 200, height: 40 });
    const left = gazeToward(spot, { left: 0, top: 380, width: 200, height: 40 });

    // A la derecha el vector es positivo; a la izquierda, negativo. Nunca se
    // sale de 4 px en horizontal ni de 3 en vertical.
    expect(right.dx).toBeGreaterThan(0);
    expect(left.dx).toBeLessThan(0);
    for (const gaze of [right, left]) {
      expect(Math.abs(gaze.dx)).toBeLessThanOrEqual(4);
      expect(Math.abs(gaze.dy)).toBeLessThanOrEqual(3);
    }
  });

  it('sin campo no mira a ningún lado', () => {
    expect(gazeToward({ left: 0, top: 0 }, null)).toEqual({ dx: 0, dy: 0 });
  });
  describe('en reposo, junto a un diálogo', () => {
    // Esquina de reposo en móvil: abajo a la derecha.
    const orb: Box = { left: 300, top: 700, width: ORB, height: ORB };

    it('sin nada debajo no se mueve', () => {
      expect(restingLift(orb, [])).toBe(0);
      expect(restingLift(orb, [{ left: 0, top: 0, width: 100, height: 40 }])).toBe(0);
    });

    it('si pisa un botón, sube por encima con margen', () => {
      const boton: Box = { left: 200, top: 720, width: 180, height: 44 };
      const lift = restingLift(orb, [boton])!;
      expect(lift).toBeLessThan(0);
      expect(orb.top + lift + ORB).toBeLessThanOrEqual(boton.top - 14);
    });

    it('si al subir cae sobre otro control, sigue subiendo', () => {
      const boton: Box = { left: 200, top: 720, width: 180, height: 44 };
      const campo: Box = { left: 0, top: 600, width: 400, height: 56 };
      const top = orb.top + restingLift(orb, [boton, campo])!;
      expect(top + ORB).toBeLessThanOrEqual(campo.top);
    });

    it('si no queda hueco dentro de la ventana, lo dice en vez de salirse', () => {
      // Un formulario a pantalla completa: campos a todo lo ancho hasta arriba.
      const campos: Box[] = Array.from({ length: 10 }, (_, i) => ({ left: 28, top: 20 + i * 72, width: 334, height: 56 }));
      expect(restingLift(orb, campos)).toBeNull();
    });
  });
});
