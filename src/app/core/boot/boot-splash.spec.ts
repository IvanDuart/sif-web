import { hideBootSplash } from './boot-splash';

describe('hideBootSplash', () => {
  let splash: HTMLElement;

  beforeEach(() => {
    splash = document.createElement('div');
    splash.id = 'app-boot';
    document.body.appendChild(splash);
  });

  afterEach(() => {
    splash.remove();
    delete (window as Window & { __appBootSlowTimer?: number }).__appBootSlowTimer;
  });

  it('retira la pantalla de arranque', (done) => {
    hideBootSplash();
    // Con o sin movimiento reducido, acaba fuera del documento.
    setTimeout(() => {
      expect(document.getElementById('app-boot')).toBeNull();
      done();
    }, 450);
  });

  it('cancela el aviso de "está tardando"', () => {
    const win = window as Window & { __appBootSlowTimer?: number };
    const spy = jasmine.createSpy('slow');
    win.__appBootSlowTimer = window.setTimeout(spy, 0);
    hideBootSplash();
    expect(win.__appBootSlowTimer).toBeUndefined();
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        expect(spy).not.toHaveBeenCalled();
        resolve();
      }, 10),
    );
  });

  it('es idempotente y no falla sin pantalla de arranque', () => {
    hideBootSplash();
    expect(() => hideBootSplash()).not.toThrow();
    splash.remove();
    expect(() => hideBootSplash()).not.toThrow();
  });
});
