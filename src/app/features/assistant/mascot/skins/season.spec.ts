import { SEASON_KEY, currentSeason, seasonOf } from './season';

describe('la temporada de la mascota', () => {
  afterEach(() => localStorage.removeItem(SEASON_KEY));

  it('en diciembre y hasta Reyes lleva gorro de Navidad', () => {
    expect(seasonOf(new Date(2026, 11, 1))).toBe('navidad');
    expect(seasonOf(new Date(2026, 11, 31))).toBe('navidad');
    expect(seasonOf(new Date(2027, 0, 6))).toBe('navidad');
  });

  it('el resto del año, nada', () => {
    expect(seasonOf(new Date(2027, 0, 7))).toBeNull();
    expect(seasonOf(new Date(2026, 10, 30))).toBeNull();
    expect(seasonOf(new Date(2026, 6, 15))).toBeNull();
  });

  it('se puede apagar', () => {
    localStorage.setItem(SEASON_KEY, '0');
    expect(currentSeason(new Date(2026, 11, 24))).toBeNull();
  });
});
