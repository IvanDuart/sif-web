import { TestBed } from '@angular/core/testing';

import { MascotNestService, REST_LEFT, REST_RIGHT } from './mascot-nest.service';
import { DEFAULT_NEST, NEST_KEY } from './nest';
import { restingSpot } from './placement';

describe('MascotNestService', () => {
  const root = document.documentElement.style;

  beforeEach(() => localStorage.removeItem(NEST_KEY));
  afterEach(() => {
    localStorage.removeItem(NEST_KEY);
    root.removeProperty(REST_LEFT);
    root.removeProperty(REST_RIGHT);
  });

  function service(): MascotNestService {
    const nests = TestBed.inject(MascotNestService);
    TestBed.tick();
    return nests;
  }

  it('en la esquina de siempre no publica nada: manda el CSS de siempre', () => {
    const nests = service();
    expect(nests.isDefault()).toBeTrue();
    expect(root.getPropertyValue(REST_RIGHT)).toBe('');
    const viewport = { width: 1200, height: 800 };
    expect(nests.restSpot(viewport)).toEqual(restingSpot(viewport));
  });

  it('llevada a otro sitio, lo publica, lo recuerda y lo usa como origen', () => {
    const nests = service();
    nests.set({ side: 'left', corner: 'top', frac: 0 });
    TestBed.tick();

    expect(root.getPropertyValue(REST_LEFT)).not.toBe('');
    expect(nests.left()).toBeTrue();
    expect(JSON.parse(localStorage.getItem(NEST_KEY)!)).toEqual({ side: 'left', corner: 'top', frac: 0 });
    expect(nests.restSpot({ width: 1200, height: 800 })).toEqual({ left: 24, top: 24 });
  });

  it('devuelta a su esquina, olvida el sitio y deja de publicarlo', () => {
    const nests = service();
    nests.set({ side: 'left', corner: 'top', frac: 0 });
    TestBed.tick();
    nests.set(DEFAULT_NEST);
    TestBed.tick();

    expect(localStorage.getItem(NEST_KEY)).toBeNull();
    expect(root.getPropertyValue(REST_LEFT)).toBe('');
  });

  it('al recargar, vuelve a donde la dejaron', () => {
    localStorage.setItem(NEST_KEY, JSON.stringify({ side: 'left', corner: null, frac: 0.5 }));
    expect(service().nest()).toEqual({ side: 'left', corner: null, frac: 0.5 });
  });
});
