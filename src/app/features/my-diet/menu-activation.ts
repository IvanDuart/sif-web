import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, EMPTY, switchMap } from 'rxjs';

import { MenuService } from '../../core/api/services/menu.api';
import { Menu } from '../../core/api/models/menu.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { ConfirmService, NotificationService } from '../../core/ui';

/**
 * Activar o desactivar una dieta del propio paciente, desde el historial y
 * desde el detalle de un menú antiguo. Activar una deja las demás inactivas
 * en el servidor; desactivar pide confirmación porque deja al paciente sin
 * dieta vigente.
 */
@Injectable({ providedIn: 'root' })
export class MenuActivation {
  private readonly menuService = inject(MenuService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  /** Emite el menú actualizado; no emite nada si se cancela la confirmación. */
  setActive(menu: Menu, active: boolean): Observable<Menu> {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return EMPTY;

    const update = () => this.menuService.update(tenantId, menu.id, { isActive: active });
    const request$ = active
      ? update()
      : this.confirm
          .confirm({
            label: this.transloco.translate('menu_history_patient.deactivate_confirm_title'),
            content: this.transloco.translate('menu_history_patient.deactivate_confirm_content'),
            yes: this.transloco.translate('menu_history.deactivate'),
            no: this.transloco.translate('common.cancel'),
          })
          .pipe(switchMap((ok) => (ok ? update() : EMPTY)));

    return new Observable<Menu>((subscriber) =>
      request$.subscribe({
        next: (updated) => {
          this.notify.success(
            this.transloco.translate(active ? 'menu_history.activated' : 'menu_history.deactivated')
          );
          subscriber.next(updated);
          subscriber.complete();
        },
        error: (error) => subscriber.error(error),
        complete: () => subscriber.complete(),
      })
    );
  }
}
