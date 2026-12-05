import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { BehaviorSubject, Observable } from 'rxjs';

import { patientGuard } from './patient.guard';
import { AuthService } from './auth.service';
import { TenantContextService } from '../tenant/tenant-context.service';

describe('la entrada al área del paciente', () => {
  let isTenantLoaded$: BehaviorSubject<boolean>;
  let isPatient: ReturnType<typeof signal<boolean>>;

  function run(): Promise<boolean | UrlTree> {
    return new Promise((resolve) => {
      const result = TestBed.runInInjectionContext(() =>
        patientGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot)
      );
      (result as Observable<boolean | UrlTree>).subscribe(resolve);
    });
  }

  function urlOf(result: boolean | UrlTree): string {
    return result === true || result === false ? String(result) : result.toString();
  }

  beforeEach(() => {
    isTenantLoaded$ = new BehaviorSubject<boolean>(false);
    isPatient = signal(false);

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: { isTenantLoaded$ } },
        { provide: TenantContextService, useValue: { isPatient } },
      ],
    });
  });

  it('espera a que cargue el centro antes de decidir (refresco en frío)', async () => {
    const guard = run();
    setTimeout(() => {
      isPatient.set(true);
      isTenantLoaded$.next(true);
    });
    await expectAsync(guard).toBeResolvedTo(true);
  });

  it('el staff vuelve al panel', async () => {
    isTenantLoaded$.next(true);
    expect(urlOf(await run())).toBe('/dashboard');
  });
});
