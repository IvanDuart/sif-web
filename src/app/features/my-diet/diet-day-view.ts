import { Component, computed, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { RouterModule } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';

import { Meal } from '../../core/api/models/meal.model';
import { UserTenantProfileFixedMealsDto } from '../../core/api/models/user.model';
import { EmptyState } from '../../shared/ui/empty-state';
import { MealExchanges } from './exchanges/meal-exchanges';
import { DAY_KEYS, MEAL_LABELS, buildDayAgenda, todayDayKey } from './diet-agenda';

/**
 * Selector de día + agenda de comidas de una dieta. Lo usan «Mi dieta» (menú
 * activo, con pautas fijas y la próxima comida resaltada) y el detalle de un
 * menú del historial. Cada comida del menú enseña sus raciones de intercambio
 * si el centro las ofrece.
 */
@Component({
  selector: 'app-diet-day-view',
  standalone: true,
  imports: [RouterModule, TranslocoDirective, EmptyState, MealExchanges],
  template: `
    <div class="space-y-6" *transloco="let t">
      <div class="day-tabs" role="group" [attr.aria-label]="t('my_diet.select_day')">
        @for (day of weekDays; track day) {
          <button
            type="button"
            class="day-tab"
            [class.is-today]="day === todayKey"
            [attr.aria-pressed]="selectedDay() === day"
            (click)="selectedDay.set(day)"
          >
            {{ dayShort(day) }}
          </button>
        }
      </div>

      @if (entries().length > 0) {
        <ul class="divide-y divide-line overflow-hidden rounded-md border border-line bg-surface-0 dark:bg-surface-800">
          @for (entry of entries(); track entry.key) {
            <li class="meal-row flex items-start gap-3 px-4 py-3.5" [attr.data-next]="entry.key === nextEntryKey() ? '' : null">
              <span class="grid size-11 shrink-0 place-items-center rounded-md bg-surface-100 text-surface-500 dark:bg-surface-900 dark:text-surface-400">
                <i [class]="entry.icon" aria-hidden="true"></i>
              </span>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-baseline gap-x-2">
                  <h2 class="font-display text-base font-bold tracking-tight text-surface-900 dark:text-surface-0">
                    {{ mealLabel(entry.mealType) }}
                  </h2>
                  @if (entry.everyDay) {
                    <span class="text-xs text-surface-400">· {{ t('my_diet.every_day') }}</span>
                  }
                </div>
                <p class="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-surface-500 dark:text-surface-400">
                  {{ entry.description }}
                </p>
                @if (entry.recipeId) {
                  <a class="recipe-chip" [routerLink]="['/recipes', entry.recipeId]" [queryParams]="{ servings: entry.servings || 1 }">
                    <i class="fa-solid fa-book-open" aria-hidden="true"></i>
                    {{ t('recipes.view_recipe') }}: {{ entry.recipeName || t('recipes.title') }}
                    @if (entry.servings) {
                      <span>· {{ entry.servings }} {{ t('recipes.servings_short') }}</span>
                    }
                  </a>
                }
                @if (!entry.everyDay) {
                  <!-- Raciones de intercambio: las pautas fijas no son comidas del backend. -->
                  <app-meal-exchanges [mealId]="entry.key" />
                }
              </div>
              @if (entry.time) {
                <span class="shrink-0 pt-0.5 text-sm tabular-nums text-surface-400">{{ entry.time }}</span>
              }
            </li>
          }
        </ul>
      } @else {
        <div class="data-card">
          <app-empty-state
            icon="fa-solid fa-utensils"
            [title]="t('my_diet.empty_day_title')"
            [description]="t('my_diet.empty_day')"
          />
        </div>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    /* ── Selector de día ─────────────────────────────────────────────── */
    .day-tabs {
      display: flex;
      gap: 8px;
      overflow-x: auto;
      padding-bottom: 4px;
      scrollbar-width: none;
    }
    .day-tabs::-webkit-scrollbar { display: none; }
    .day-tab {
      flex: none;
      min-width: 52px;
      padding: 8px 14px;
      border-radius: var(--r-pill);
      font-size: 13px;
      font-weight: 500;
      color: var(--ink-2);
      transition: background-color var(--motion-duration-fast) var(--motion-ease-out),
        color var(--motion-duration-fast) var(--motion-ease-out);
    }
    .day-tab:hover { background: var(--sunken); color: var(--ink); }
    .day-tab[aria-pressed="true"] {
      background: var(--primary-soft);
      color: var(--accent-text);
      font-weight: 600;
    }
    .day-tab.is-today:not([aria-pressed="true"]) { color: var(--accent); }

    /* ── Fila de comida ──────────────────────────────────────────────── */
    .meal-row[data-next] { background: var(--primary-soft); }

    /* Pastilla "Ver receta" de la comida pautada. */
    .recipe-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-top: 8px;
      padding: 3px 10px;
      border-radius: var(--r-pill);
      border: 1px solid color-mix(in srgb, var(--brand-primary) 35%, transparent);
      background: color-mix(in srgb, var(--brand-primary) 10%, transparent);
      color: var(--accent-text);
      font-size: 12px;
      font-weight: 600;
      transition: background-color var(--motion-duration-fast) var(--motion-ease-out);
    }
    .recipe-chip:hover { background: color-mix(in srgb, var(--brand-primary) 18%, transparent); }

    @media (prefers-reduced-motion: reduce) {
      .day-tab { transition: none; }
    }
  `],
})
export class DietDayView {
  private readonly transloco = inject(TranslocoService);

  readonly meals = input.required<Meal[]>();
  /** Pautas fijas del perfil: solo tienen sentido en la dieta vigente. */
  readonly fixedMeals = input<UserTenantProfileFixedMealsDto | null>(null);
  /** Resalta la próxima comida de hoy (no en un menú que ya no se sigue). */
  readonly highlightNext = input(true);

  readonly weekDays = DAY_KEYS;
  readonly todayKey = todayDayKey();
  readonly selectedDay = signal<string>(this.todayKey);

  readonly entries = computed(() => buildDayAgenda(this.meals(), this.fixedMeals(), this.selectedDay()));

  /** Clave de la próxima comida, solo cuando el día seleccionado es hoy. */
  readonly nextEntryKey = computed<string | null>(() => {
    if (!this.highlightNext() || this.selectedDay() !== this.todayKey) return null;
    const hour = new Date().getHours();
    const all = this.entries();
    const index = all.findIndex((entry) => entry.hour >= hour);
    return index < 0 ? null : all[index].key;
  });

  dayShort(day: string): string {
    return this.transloco.translate(`diet_detail.days.${day.toLowerCase()}`, { defaultValue: day }).slice(0, 3);
  }

  mealLabel(mealType: string): string {
    return this.transloco.translate(`diet_detail.meal_types.${mealType.toLowerCase()}`, {
      defaultValue: MEAL_LABELS[mealType.toUpperCase()] ?? mealType,
    });
  }
}
