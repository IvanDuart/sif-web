/**
 * Lo que la mascota se pone por temporada, sin que nadie lo elija.
 *
 * No es un accesorio del armario a propósito: los accesorios viajan al
 * backend, que rechaza los que no conoce (`assistant_invalid_accessory`), y un
 * gorro que sólo vale tres semanas al año no merece una columna. Se calcula
 * con la fecha y se pinta encima de lo que lleve, salvo que ya lleve algo en
 * la cabeza.
 *
 * Fuera con `localStorage['mascot-season'] = '0'`.
 */
export type Season = 'navidad';

export const SEASON_KEY = 'mascot-season';

/** Del 1 de diciembre al 6 de enero, Reyes incluido. */
export function seasonOf(date: Date): Season | null {
  const month = date.getMonth();
  const day = date.getDate();
  if (month === 11 || (month === 0 && day <= 6)) return 'navidad';
  return null;
}

export function currentSeason(now = new Date()): Season | null {
  try {
    if (window.localStorage.getItem(SEASON_KEY) === '0') return null;
  } catch {
    // Sin almacenamiento, temporada normal.
  }
  return seasonOf(now);
}
