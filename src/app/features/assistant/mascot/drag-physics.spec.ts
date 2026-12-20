import { DragPhysics } from './drag-physics';

describe('la física del arrastre', () => {
  function run(sim: DragPhysics, seconds: number, towards: { x: number; y: number } | null = null): void {
    for (let t = 0; t < seconds; t += 1 / 240) sim.tick(1 / 240, towards);
  }

  it('cogida, sigue al puntero', () => {
    const sim = new DragPhysics({ x: 0, y: 0 });
    run(sim, 0.5, { x: 200, y: 100 });
    expect(sim.p.x).toBeCloseTo(200, 0);
    expect(sim.p.y).toBeCloseTo(100, 0);
  });

  it('una esquina cercana tira de ella, una lejana no', () => {
    const corner = { x: 100, y: 100 };
    const near = DragPhysics.pulled({ x: 80, y: 100 }, [corner]);
    expect(near.x).toBeGreaterThan(80);
    expect(DragPhysics.pulled({ x: 0, y: 0 }, [corner])).toEqual({ x: 0, y: 0 });
  });

  it('soltada, llega a su nido, se para y se queda quieta del todo', () => {
    const sim = new DragPhysics({ x: 500, y: 300 });
    sim.release({ at: { x: 1000, y: 300 }, wallX: 1, wallY: 0 }, { x: 1500, y: 0 });
    run(sim, 4);
    expect(sim.phase).toBe('rest');
    expect(sim.p).toEqual({ x: 1000, y: 300 });
    expect(sim.quiet).toBeTrue();
  });

  it('nunca atraviesa la pared contra la que va', () => {
    const sim = new DragPhysics({ x: 500, y: 300 });
    sim.release({ at: { x: 1000, y: 300 }, wallX: 1, wallY: 0 }, { x: 5000, y: 0 });
    for (let t = 0; t < 3; t += 1 / 240) {
      sim.tick(1 / 240, null);
      expect(sim.p.x).toBeLessThanOrEqual(1000);
    }
  });

  it('mientras va deprisa mira hacia donde va', () => {
    const sim = new DragPhysics({ x: 0, y: 0 });
    run(sim, 0.03, { x: 400, y: 0 });
    expect(sim.look()?.dx).toBe(4);
  });
});
