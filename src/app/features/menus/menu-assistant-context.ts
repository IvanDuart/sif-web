import { Meal } from '../../core/api/models/meal.model';

/** Caracteres de cada plato que se le cuentan a Nuti. */
export const MEAL_TEXT_LIMIT = 300;

/**
 * Los platos de un día del menú, por tipo de comida, para el contexto de
 * pantalla de Nuti: así puede decir qué se come y no solo qué huecos están
 * ocupados. La descripción manda; si no la hay, el nombre de la receta.
 * Las comidas sin texto se cuentan como "(sin descripción)".
 *
 * Va un día por clave porque el servidor corta cada valor a 4000 caracteres:
 * con todo el menú en una sola, un menú largo perdía los últimos días.
 */
export function mealsOfDayForAssistant(meals: readonly Meal[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const meal of meals) {
    const text = (meal.description?.trim() || meal.recipeName?.trim() || '(sin descripción)').replace(/\s+/g, ' ');
    const short = text.length > MEAL_TEXT_LIMIT ? `${text.slice(0, MEAL_TEXT_LIMIT)}…` : text;
    // Dos comidas del mismo tipo el mismo día no se pisan.
    out[meal.mealType] = out[meal.mealType] ? `${out[meal.mealType]} | ${short}` : short;
  }
  return out;
}
