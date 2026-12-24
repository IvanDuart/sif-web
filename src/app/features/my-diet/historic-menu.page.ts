import { Component, OnInit, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiButtonLoading } from '@taiga-ui/kit';

import { MenuService } from '../../core/api/services/menu.api';
import { MealService } from '../../core/api/services/meal.api';
import { Menu } from '../../core/api/models/menu.model';
import { Meal } from '../../core/api/models/meal.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { patientMenuName } from '../../shared/utils/menu-name';
import { DietDayView } from './diet-day-view';
import { MenuActivation } from './menu-activation';

/**
 * Una dieta del historial (`/my-diet/history/:menuId`): sus comidas por día y,
 * si no es la vigente, «Activar esta dieta», como en la app.
 */
@Component({
  selector: 'app-historic-menu',
  standalone: true,
  imports: [DatePipe, RouterModule, TranslocoDirective, TuiBadge, TuiButton, TuiButtonLoading, DietDayView],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './historic-menu.page.html',
})
export default class HistoricMenuPage implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly menuService = inject(MenuService);
  private readonly mealService = inject(MealService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly activation = inject(MenuActivation);

  readonly loading = signal(true);
  readonly notFound = signal(false);
  readonly menu = signal<Menu | null>(null);
  readonly meals = signal<Meal[]>([]);
  readonly activating = signal(false);
  readonly canWrite = this.tenantCtx.canWriteOwnData;
  protected readonly menuName = patientMenuName;

  ngOnInit(): void {
    this.load();
  }

  isActive(menu: Menu): boolean {
    return !!(menu.isActive || menu.active);
  }

  private load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const menuId = this.route.snapshot.paramMap.get('menuId');
    if (!tenantId || !menuId) return;

    this.loading.set(true);
    this.menuService.getById(tenantId, menuId).subscribe({
      next: (menu) => {
        this.menu.set(menu);
        if (menu.meals?.length) {
          this.meals.set(menu.meals);
          this.loading.set(false);
          return;
        }
        this.mealService.getByMenuId(tenantId, menu.id).subscribe({
          next: (page) => {
            this.meals.set(page?.content ?? []);
            this.loading.set(false);
          },
          error: () => this.loading.set(false),
        });
      },
      error: () => {
        this.notFound.set(true);
        this.loading.set(false);
      },
    });
  }

  activate(): void {
    const menu = this.menu();
    if (!menu) return;
    this.activating.set(true);
    this.activation.setActive(menu, true).subscribe({
      next: (updated) => this.menu.set({ ...menu, ...updated, isActive: true }),
      error: () => this.activating.set(false),
      complete: () => this.activating.set(false),
    });
  }
}
