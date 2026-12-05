import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { BehaviorSubject, Observable, of, throwError } from 'rxjs';

import { consentGuard } from './consent.guard';
import { AuthService } from './auth.service';
import { TenantContextService } from '../tenant/tenant-context.service';
import { ConsentService } from '../api/services/consent.api';
import { ConsentCurrent } from '../api/models/consent.model';

describe('el consentimiento antes de entrar', () => {
  let isPatient: ReturnType<typeof signal<boolean>>;
  let getCurrent: jasmine.Spy;

  const document = { id: 'd1', version: 2, title: 'C', content: '', language: 'es', publishedAt: '' };

  function current(partial: Partial<ConsentCurrent>): ConsentCurrent {
    return { required: true, document, accepted: false, acceptedAt: null, ...partial };
  }

  function run(): Promise<boolean | UrlTree> {
    return new Promise((resolve) => {
      const result = TestBed.runInInjectionContext(() =>
        consentGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)
      );
      (result as Observable<boolean | UrlTree>).subscribe(resolve);
    });
  }

  function urlOf(result: boolean | UrlTree): string {
    return result === true || result === false ? String(result) : result.toString();
  }

  beforeEach(() => {
    isPatient = signal(true);
    getCurrent = jasmine.createSpy('getCurrent');

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isTenantLoaded$: new BehaviorSubject(true) } },
        { provide: TenantContextService, useValue: { isPatient, currentTenantId: () => 't1' } },
        { provide: ConsentService, useValue: { getCurrent } },
      ],
    });
  });

  it('el paciente que no lo ha aceptado va a /consent', async () => {
    getCurrent.and.returnValue(of(current({})));
    expect(urlOf(await run())).toBe('/consent');
  });

  it('aceptado o no exigido: pasa', async () => {
    getCurrent.and.returnValue(of(current({ accepted: true })));
    expect(await run()).toBeTrue();
    getCurrent.and.returnValue(of(current({ required: false })));
    expect(await run()).toBeTrue();
    getCurrent.and.returnValue(of(current({ document: null })));
    expect(await run()).toBeTrue();
  });

  it('si no se puede consultar, deja pasar (el backend sigue protegiendo)', async () => {
    getCurrent.and.returnValue(throwError(() => new Error('offline')));
    expect(await run()).toBeTrue();
  });

  it('el staff ni lo consulta', async () => {
    isPatient.set(false);
    expect(await run()).toBeTrue();
    expect(getCurrent).not.toHaveBeenCalled();
  });
});
