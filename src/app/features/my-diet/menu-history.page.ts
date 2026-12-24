import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiSwitch } from '@taiga-ui/kit';

import { MenuService } from '../../core/api/services/menu.api';
import { Menu } from '../../core/api/models/menu.model';
import { AuthService } from '../../core/auth/auth.service';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { PageHeader } from '../../shared/ui/page-header';
import { patientMenuName } from '../../shared/utils/menu-name';
import { MenuActivation } from './menu-activation';

/** Historial de dietas del paciente (`/my-diet/history`), como en la app. */
@Component({
  selector: 'app-menu-history',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterModule, TranslocoDirective, TuiBadge, TuiButton, TuiSwitch, EmptyState, PageHeader],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './menu-history.page.html',
})
export default class MenuHistoryPage implements OnInit {
  private readonly menuService = inject(MenuService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly activation = inject(MenuActivation);

  readonly loading = signal(true);
  readonly menus = signal<Menu[]>([]);
  readonly updatingId = signal<string | null>(null);
  /**
   * Estado de cada interruptor. Va aparte del menú para poder devolverlo a su
   * sitio si se cancela la confirmación: `ngModel` no repinta si su valor de
   * entrada no cambia.
   */
  readonly switchOn = signal<Record<string, boolean>>({});
  /** En pausa, de alta o en abandono el historial se consulta, no se cambia. */
  readonly canWrite = this.tenantCtx.canWriteOwnData;
  protected readonly menuName = patientMenuName;

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    this.loading.set(true);
    this.menuService.history(tenantId, userId).subscribe({
      next: (page) => {
        const menus = page.content ?? [];
        this.menus.set(menus);
        this.switchOn.set(Object.fromEntries(menus.map((m) => [m.id, this.isActive(m)])));
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  isActive(menu: Menu): boolean {
    return !!(menu.isActive || menu.active);
  }

  toggle(menu: Menu, active: boolean): void {
    let changed = false;
    const revert = () => this.switchOn.update((state) => ({ ...state, [menu.id]: !active }));
    this.switchOn.update((state) => ({ ...state, [menu.id]: active }));
    this.updatingId.set(menu.id);
    this.activation.setActive(menu, active).subscribe({
      next: () => {
        changed = true;
        // Activar una dieta desactiva las demás en el servidor: se recarga todo.
        this.load();
      },
      error: () => {
        revert();
        this.updatingId.set(null);
      },
      complete: () => {
        // Confirmación cancelada: el interruptor vuelve a su sitio.
        if (!changed) revert();
        this.updatingId.set(null);
      },
    });
  }
}
