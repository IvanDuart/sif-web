import { DiaryEntryItemDto } from '../../../core/api/models/diary.model';
import { ExchangeSelection, formatExchangeAmount, gramsForMeal, swapItems } from './exchange-format';

describe('exchange-format', () => {
  it('gramsForMeal multiplies rations by grams per ration', () => {
    expect(gramsForMeal(2, 30)).toBe(60);
    expect(gramsForMeal(1.5, 40)).toBe(60);
    expect(gramsForMeal(2, 0)).toBeNull();
    expect(gramsForMeal(2, null)).toBeNull();
    expect(gramsForMeal(0, 30)).toBeNull();
  });

  it('formatExchangeAmount keeps decimals only when they matter', () => {
    expect(formatExchangeAmount(2, 'es')).toBe('2');
    expect(formatExchangeAmount(1.5, 'es')).toBe('1,5');
    expect(formatExchangeAmount(1.5, 'en')).toBe('1.5');
  });

  describe('swapItems', () => {
    const existing: DiaryEntryItemDto[] = [
      { id: 'i1', foodId: 'f1', foodName: 'Arroz', quantityG: 80 },
      { id: 'i2', foodId: '', foodName: 'Sin alimento', quantityG: 10 },
    ];

    it('sends the chosen equivalent with its grams', () => {
      const selection = {
        exchange: { id: 'e', groupId: 'g', groupName: 'Farináceos', targetRations: 2 },
        equivalent: { id: 'q', groupId: 'g', foodId: 'pan', foodName: 'Pan', rationsPerUnit: 1, gramsPerRation: 33.33 },
        grams: 66.66,
      } as ExchangeSelection;
      expect(swapItems(selection, existing)).toEqual([{ foodId: 'pan', quantityG: 66.7 }]);
    });

    it('keeps the items already logged when nothing new was chosen', () => {
      expect(swapItems(null, existing)).toEqual([{ foodId: 'f1', quantityG: 80 }]);
    });

    it('sends nothing when there is nothing to keep', () => {
      expect(swapItems(null, [])).toBeUndefined();
      expect(swapItems(null, null)).toBeUndefined();
    });
  });
});
