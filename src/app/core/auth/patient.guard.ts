import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';

import { TenantContextService } from '../tenant/tenant-context.service';
import { AuthService } from './auth.service';
import { afterTenantLoaded } from './tenant-ready';

/**
 * Rutas del área del paciente (`/my-…`): sólo para quien es paciente en el
 * centro activo. El staff que llega por URL vuelve al panel, donde tiene su
 * propia versión de cada pantalla.
 *
 * Igual que `chatGuard`, espera a que cargue el centro: en un refresco en frío
 * la membresía todavía está vacía y rebotaría al paciente.
 */
export const patientGuard: CanActivateFn = () => {
  const tenantCtx = inject(TenantContextService);
  const authService = inject(AuthService);
  const router = inject(Router);

  return afterTenantLoaded<boolean | UrlTree>(authService, () =>
    tenantCtx.isPatient() ? true : router.createUrlTree(['/dashboard'])
  );
};
