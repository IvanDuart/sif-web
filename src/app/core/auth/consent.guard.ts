import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';
import { Observable, catchError, map, of } from 'rxjs';

import { ConsentService } from '../api/services/consent.api';
import { mustAcceptConsent } from '../api/models/consent.model';
import { TenantContextService } from '../tenant/tenant-context.service';
import { AuthService } from './auth.service';
import { afterTenantLoaded } from './tenant-ready';

/**
 * Antes de entrar al área autenticada, un paciente sin el consentimiento
 * vigente aceptado va a `/consent`, igual que en la app. Así no llega a ver
 * pantallas que fallarían una tras otra con `403 CONSENT_REQUIRED`.
 *
 * Va en la ruta del `Shell`: se evalúa al entrar (y al volver de `/consent`),
 * no en cada cambio de pantalla. Si el consentimiento se revoca o el centro
 * publica una versión nueva durante la sesión, `errorInterceptor` lleva a
 * `/consent` con el primer `403 CONSENT_REQUIRED`.
 *
 * Si no se puede consultar, se deja pasar (como la app sin conexión): el
 * backend sigue protegiendo cada ruta.
 */
export const consentGuard: CanActivateFn = () => {
  const tenantCtx = inject(TenantContextService);
  const authService = inject(AuthService);
  const consentService = inject(ConsentService);
  const router = inject(Router);

  return afterTenantLoaded<boolean | UrlTree>(authService, (): Observable<boolean | UrlTree> | boolean => {
    const tenantId = tenantCtx.currentTenantId();
    if (!tenantCtx.isPatient() || !tenantId) return true;

    return consentService.getCurrent(tenantId, true).pipe(
      map((current) => (mustAcceptConsent(current) ? router.createUrlTree(['/consent']) : true)),
      catchError(() => of(true))
    );
  });
};
