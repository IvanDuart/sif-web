/**
 * Nombre del menú tal como lo ve el paciente.
 *
 * Al crear un menú desde una plantilla, el nombre se proponía con el sufijo
 * «- Copia», y en «Mi Dieta» el paciente leía «Dieta Ensalada de langostinos -
 * Copia». Mientras no haya un nombre público separado del interno, se quita
 * ese sufijo (y sus variantes) al mostrarlo.
 */
const COPY_SUFFIX = /\s*(?:[-–—]\s*(?:copia|copy)(?:\s*\d+)?|\((?:copia|copy)(?:\s*\d+)?\))\s*$/i;

export function patientMenuName(name: string | null | undefined): string {
  let clean = (name ?? '').trim();
  // Una copia de una copia acumula sufijos.
  while (COPY_SUFFIX.test(clean)) {
    clean = clean.replace(COPY_SUFFIX, '').trim();
  }
  return clean;
}
