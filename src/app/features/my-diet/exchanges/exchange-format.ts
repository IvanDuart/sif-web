import { DiaryEntryItemDto, DiaryEntryItemRequest } from '../../../core/api/models/diary.model';
import { ExchangeEquivalentDto, MealExchangeDto } from '../../../core/api/models/exchange.model';

/** Equivalente elegido para sustituir una comida, con los gramos ya calculados. */
export interface ExchangeSelection {
  exchange: MealExchangeDto;
  equivalent: ExchangeEquivalentDto;
  grams: number;
}

/**
 * Gramos de un equivalente para una comida con `targetRations` raciones del
 * grupo. Regla del contrato: `targetRations × gramsPerRation`. Sin
 * `gramsPerRation` válido no se puede calcular.
 */
export function gramsForMeal(targetRations: number, gramsPerRation: number | null | undefined): number | null {
  if (typeof gramsPerRation !== 'number' || !(gramsPerRation > 0)) return null;
  const grams = targetRations * gramsPerRation;
  return grams > 0 ? grams : null;
}

/**
 * Raciones o gramos con el separador del idioma. Las raciones pueden llevar
 * decimales (`1,5`): solo se quitan cuando no aportan nada.
 */
export function formatExchangeAmount(value: number, lang: string): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 2 }).format(value);
}

/**
 * Ítems que se envían al registrar una comida como SWAPPED: el equivalente
 * elegido o, si no se eligió otro, los que ya tenía el registro (para no
 * borrarlos al editar solo la nota). `undefined` = sin ítems.
 */
export function swapItems(
  selection: ExchangeSelection | null,
  existing: readonly DiaryEntryItemDto[] | null | undefined
): DiaryEntryItemRequest[] | undefined {
  if (selection) {
    return [{ foodId: selection.equivalent.foodId, quantityG: round(selection.grams) }];
  }
  const kept = (existing ?? [])
    .filter((item) => !!item.foodId)
    .map((item) => ({ foodId: item.foodId, quantityG: item.quantityG }));
  return kept.length > 0 ? kept : undefined;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
