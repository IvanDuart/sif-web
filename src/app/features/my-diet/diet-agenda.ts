import { Meal } from '../../core/api/models/meal.model';
import { UserTenantProfileFixedMealsDto } from '../../core/api/models/user.model';

/**
 * Agenda semanal de una dieta, compartida por «Mi dieta» (el menú activo) y
 * por el detalle de un menú del historial.
 */

/** Semana de lunes a domingo, como la app nativa. */
export const DAY_KEYS = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'] as const;

const JS_DAY_TO_KEY: Record<number, string> = {
  0: 'DOMINGO',
  1: 'LUNES',
  2: 'MARTES',
  3: 'MIERCOLES',
  4: 'JUEVES',
  5: 'VIERNES',
  6: 'SABADO',
};

/** Clave del día de hoy (`LUNES`…`DOMINGO`). */
export function todayDayKey(now = new Date()): string {
  return JS_DAY_TO_KEY[now.getDay()] ?? 'LUNES';
}

/** Hora orientativa de cada comida (la API no guarda hora propia). */
export const MEAL_HOURS: Record<string, number> = {
  DESAYUNO: 8,
  MEDIA_MANANA: 10,
  ALMUERZO: 11,
  COMIDA: 13,
  MERIENDA: 17,
  CENA: 21,
};

const MEAL_ICONS: Record<string, string> = {
  DESAYUNO: 'fa-solid fa-mug-saucer',
  MEDIA_MANANA: 'fa-solid fa-mug-hot',
  ALMUERZO: 'fa-solid fa-mug-hot',
  COMIDA: 'fa-solid fa-bowl-food',
  MERIENDA: 'fa-solid fa-apple-whole',
  CENA: 'fa-solid fa-moon',
};

export const MEAL_LABELS: Record<string, string> = {
  DESAYUNO: 'Desayuno',
  MEDIA_MANANA: 'Media Mañana',
  ALMUERZO: 'Almuerzo',
  COMIDA: 'Comida',
  MERIENDA: 'Merienda',
  CENA: 'Cena',
};

/** Entrada de la agenda del día: una comida del menú o una pauta fija. */
export interface MealEntryVm {
  key: string;
  mealType: string;
  hour: number;
  time: string;
  description: string;
  /** `true` si viene de las pautas fijas (se repite todos los días). */
  everyDay: boolean;
  icon: string;
  /** Receta asignada a la comida, si la hay. */
  recipeId: string | null;
  recipeName: string | null;
  /** Personas/raciones pautadas de la receta. */
  servings: number | null;
}

function toEntry(
  mealType: string,
  description: string,
  everyDay: boolean,
  key: string,
  recipeId: string | null = null,
  recipeName: string | null = null,
  servings: number | null = null
): MealEntryVm {
  const type = mealType.toUpperCase();
  const hour = MEAL_HOURS[type] ?? 99;
  return {
    key,
    mealType: type,
    hour,
    time: hour === 99 ? '' : `${hour.toString().padStart(2, '0')}:00`,
    description,
    everyDay,
    icon: MEAL_ICONS[type] ?? 'fa-solid fa-utensils',
    recipeId,
    recipeName,
    servings,
  };
}

/**
 * Agenda de un día: comidas del menú + pautas fijas ("todos los días"),
 * ordenadas por la hora orientativa. Si una pauta fija coincide con una comida
 * del menú, gana la del menú (es la concreta de ese día).
 */
export function buildDayAgenda(
  meals: Meal[],
  fixed: UserTenantProfileFixedMealsDto | null,
  day: string
): MealEntryVm[] {
  const fromMenu: MealEntryVm[] = meals
    .filter((meal) => meal.dayOfWeek?.toUpperCase() === day)
    .map((meal) =>
      toEntry(
        meal.mealType,
        meal.description ?? '',
        false,
        meal.id,
        meal.recipeId ?? null,
        meal.recipeName ?? null,
        meal.servings ?? null
      )
    );

  const fromFixed: MealEntryVm[] = fixed
    ? ([
        ['DESAYUNO', fixed.breakfast],
        // `LUNCH` se normaliza a `COMIDA` en `meal-enums.ts`; usar el mismo
        // valor evita duplicar la comida del menú y la pauta fija.
        ['COMIDA', fixed.lunch],
        ['MERIENDA', fixed.snack],
      ] as [string, string | null][])
        .filter(([, text]) => !!text?.trim())
        .map(([type, text]) => toEntry(type, text!.trim(), true, `fixed-${type}`))
    : [];

  const menuTypes = new Set(fromMenu.map((entry) => entry.mealType));
  return [...fromMenu, ...fromFixed.filter((entry) => !menuTypes.has(entry.mealType))].sort(
    (a, b) => a.hour - b.hour
  );
}
