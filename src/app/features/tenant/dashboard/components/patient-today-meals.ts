import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MealExchanges } from '../../../my-diet/exchanges/meal-exchanges';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { MenuService } from '../../../../core/api/services/menu.api';
import { MealService } from '../../../../core/api/services/meal.api';
import { UserTenantRoleService } from '../../../../core/api/services/user-tenant-role.api';
import { TenantContextService } from '../../../../core/tenant/tenant-context.service';
import { AuthService } from '../../../../core/auth/auth.service';
import { Meal } from '../../../../core/api/models/meal.model';
import { UserTenantProfileFixedMealsDto } from '../../../../core/api/models/user.model';

const DAY_MAP = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];

/**
 * Hora orientativa de cada comida (las comidas no traen hora propia en la API).
 * Se usa solo para destacar la siguiente comida y para ordenar la cronología
 * del día, igual que hace la app móvil nativa.
 */
const MEAL_HOURS: Record<string, number> = {
  DESAYUNO: 8,
  MEDIA_MANANA: 11,
  ALMUERZO: 11,
  COMIDA: 13,
  MERIENDA: 17,
  CENA: 21,
};

@Component({
  selector: 'app-patient-today-meals',
  standalone: true,
  imports: [CommonModule, TranslocoDirective, MealExchanges],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './patient-today-meals.html'
})
export class PatientTodayMeals implements OnInit {
  private readonly menuService = inject(MenuService);
  private readonly mealService = inject(MealService);
  private readonly userTenantRoleService = inject(UserTenantRoleService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly transloco = inject(TranslocoService);

  loading = signal(false);
  todayMeals = signal<Meal[]>([]);
  fixedMeals = signal<UserTenantProfileFixedMealsDto | null>(null);

  /** Índice de la próxima comida dentro de `todayMeals`, o -1 si ya pasaron todas. */
  readonly nextMealIndex = computed(() => {
    const hour = new Date().getHours();
    return this.todayMeals().findIndex((meal) => this.mealHour(meal.mealType) >= hour);
  });

  readonly nextMeal = computed<Meal | null>(() => {
    const index = this.nextMealIndex();
    return index < 0 ? null : this.todayMeals()[index];
  });

  /**
   * El resto del día sin la comida destacada: antes aparecía dos veces,
   * arriba como «Siguiente» y otra vez en la lista.
   */
  readonly restOfDay = computed<Meal[]>(() => {
    const next = this.nextMeal();
    return next ? this.todayMeals().filter((meal) => meal !== next) : this.todayMeals();
  });

  /** Comida ya pasada (hora orientativa anterior a la actual). */
  isPastMeal(meal: Meal): boolean {
    return this.mealHour(meal.mealType) < new Date().getHours();
  }

  /** Hora orientativa de la comida, formateada `HH:00`, o cadena vacía. */
  mealTime(mealType: string): string {
    const hour = MEAL_HOURS[mealType.toUpperCase()];
    return hour == null ? '' : `${hour.toString().padStart(2, '0')}:00`;
  }

  private mealHour(mealType: string): number {
    return MEAL_HOURS[mealType.toUpperCase()] ?? 99;
  }

  ngOnInit() {
    this.loadTodayMeals();
    this.loadFixedMeals();
  }

  private loadFixedMeals() {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    this.userTenantRoleService.getPatientFixedMeals(tenantId, userId).subscribe({
      next: (fixedMeals) => this.fixedMeals.set(fixedMeals),
      error: () => this.fixedMeals.set(null)
    });
  }

  loadTodayMeals() {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    this.loading.set(true);
    this.menuService.history(tenantId, userId).subscribe({
      next: (result) => {
        const activeMenu = (result?.content ?? []).find(m => m.isActive || m.active);
        if (!activeMenu) {
          this.loading.set(false);
          return;
        }

        if (activeMenu.meals && activeMenu.meals.length > 0) {
          this.filterMealsForToday(activeMenu.meals);
          this.loading.set(false);
        } else {
          this.mealService.getByMenuId(tenantId, activeMenu.id).subscribe({
            next: (result) => {
              this.filterMealsForToday(result?.content ?? []);
              this.loading.set(false);
            },
            error: () => this.loading.set(false)
          });
        }
      },
      error: () => this.loading.set(false)
    });
  }

  private filterMealsForToday(meals: Meal[]) {
    const todayDayOfWeek = DAY_MAP[new Date().getDay()];
    const filtered = meals.filter(m => m.dayOfWeek.toUpperCase() === todayDayOfWeek.toUpperCase());

    const mealOrder: Record<string, number> = {
      'DESAYUNO': 0,
      'MEDIA_MANANA': 1,
      'ALMUERZO': 2,
      'COMIDA': 2,
      'MERIENDA': 3,
      'CENA': 4
    };

    filtered.sort((a, b) => {
      const orderA = mealOrder[a.mealType.toUpperCase()] ?? 99;
      const orderB = mealOrder[b.mealType.toUpperCase()] ?? 99;
      return orderA - orderB;
    });

    this.todayMeals.set(filtered);
  }

  hasAnyFixedMeal(): boolean {
    const meals = this.fixedMeals();
    return !!meals && !!(meals.breakfast || meals.lunch || meals.snack || meals.observations);
  }

  todayLabel(): string {
    const todayDayOfWeek = DAY_MAP[new Date().getDay()];
    return this.transloco.translate(`diet_detail.days.${todayDayOfWeek.toLowerCase()}`, { defaultValue: todayDayOfWeek });
  }

  mealTypeLabel(mealType: string): string {
    const key = mealType.toLowerCase();
    const translations: Record<string, string> = {
      desayuno: 'Desayuno',
      media_manana: 'Media Mañana',
      almuerzo: 'Almuerzo',
      comida: 'Comida',
      merienda: 'Merienda',
      cena: 'Cena'
    };
    return this.transloco.translate(`diet_detail.meal_types.${key}`, { defaultValue: translations[key] || mealType });
  }
}
