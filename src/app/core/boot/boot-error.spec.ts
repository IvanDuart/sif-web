import { TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { provideTaiga } from '@taiga-ui/core';
import Keycloak from 'keycloak-js';

import { BootError } from './boot-error';
import { BootStatusService } from './boot-status.service';

const es = {
  boot: {
    error_title: 'No hemos podido cargar tu cuenta',
    error_desc: 'El servidor no ha respondido.',
    error_hint: 'Avisa al administrador.',
    no_tenant_title: 'Tu cuenta no tiene acceso a ningún centro',
    no_tenant_desc: 'Pide a tu centro que te invite.',
    retry: 'Reintentar',
    retrying: 'Reintentando…',
    logout: 'Cerrar sesión',
  },
};

describe('BootError', () => {
  let boot: BootStatusService;
  let keycloak: jasmine.SpyObj<Keycloak>;

  function render(): HTMLElement {
    const fixture = TestBed.createComponent(BootError);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function buttons(el: HTMLElement): string[] {
    return [...el.querySelectorAll('button')].map((b) => b.textContent!.trim());
  }

  beforeEach(() => {
    keycloak = jasmine.createSpyObj<Keycloak>('Keycloak', ['logout']);
    TestBed.configureTestingModule({
      imports: [
        BootError,
        TranslocoTestingModule.forRoot({
          langs: { es },
          translocoConfig: { availableLangs: ['es'], defaultLang: 'es' },
          preloadLangs: true,
        }),
      ],
      providers: [provideTaiga(), { provide: Keycloak, useValue: keycloak }],
    });
    boot = TestBed.inject(BootStatusService);
  });

  it('ante un fallo del perfil ofrece reintentar y cerrar sesión', () => {
    boot.set('profile_error');
    const el = render();
    expect(el.querySelector('h1')!.textContent).toContain(es.boot.error_title);
    expect(buttons(el)).toEqual([es.boot.logout, es.boot.retry]);
  });

  it('el botón de reintentar relanza el arranque', () => {
    boot.set('profile_error');
    const retry = spyOn(boot, 'retry').and.resolveTo();
    const el = render();
    (el.querySelectorAll('button')[1] as HTMLButtonElement).click();
    expect(retry).toHaveBeenCalled();
  });

  it('sin centro solo ofrece cerrar sesión', () => {
    boot.set('no_tenant');
    const el = render();
    expect(el.querySelector('h1')!.textContent).toContain(es.boot.no_tenant_title);
    expect(buttons(el)).toEqual([es.boot.logout]);
    (el.querySelector('button') as HTMLButtonElement).click();
    expect(keycloak.logout).toHaveBeenCalled();
  });
});
