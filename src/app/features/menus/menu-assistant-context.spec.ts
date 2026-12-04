import { Meal } from '../../core/api/models/meal.model';
import { MEAL_TEXT_LIMIT, mealsOfDayForAssistant } from './menu-assistant-context';

const meal = (over: Partial<Meal>): Meal => ({
  id: 'm', dayOfWeek: 'MONDAY', mealType: 'LUNCH', description: null, ...over,
});

describe('mealsOfDayForAssistant', () => {
  it('cuenta el plato de cada tipo de comida', () => {
    expect(mealsOfDayForAssistant([
      meal({ mealType: 'LUNCH', description: 'Pollo a la plancha\ncon arroz' }),
      meal({ mealType: 'DINNER', description: 'Merluza al horno' }),
    ])).toEqual({ LUNCH: 'Pollo a la plancha con arroz', DINNER: 'Merluza al horno' });
  });

  it('sin descripción usa la receta y, si tampoco hay, lo dice', () => {
    expect(mealsOfDayForAssistant([
      meal({ mealType: 'LUNCH', description: '  ', recipeName: 'Lentejas' }),
      meal({ mealType: 'DINNER' }),
    ])).toEqual({ LUNCH: 'Lentejas', DINNER: '(sin descripción)' });
  });

  it('acorta los platos muy largos', () => {
    const text = mealsOfDayForAssistant([meal({ description: 'x'.repeat(MEAL_TEXT_LIMIT + 50) })])['LUNCH'];
    expect(text.length).toBe(MEAL_TEXT_LIMIT + 1);
    expect(text.endsWith('…')).toBeTrue();
  });

  it('dos comidas del mismo tipo no se pisan', () => {
    expect(mealsOfDayForAssistant([
      meal({ description: 'Ensalada' }),
      meal({ id: 'm2', description: 'Fruta' }),
    ])).toEqual({ LUNCH: 'Ensalada | Fruta' });
  });
});
