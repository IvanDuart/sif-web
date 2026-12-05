/**
 * Idiomas de la interfaz y saneado de los valores que llegan de fuera.
 *
 * El idioma llega de tres sitios que la app no controla: el `defaultLanguage`
 * del branding del centro (texto libre en el backend), `localStorage` y el
 * propio usuario. Un valor que Transloco no sabe cargar (`esES`, `es_ES`,
 * `spanish`…) dejaba la aplicación sin traducciones y, por tanto, sin menú ni
 * contenido; y como se guardaba en `localStorage`, el fallo seguía en ese
 * navegador aunque se cambiase de centro o de usuario. Todo valor externo pasa
 * por aquí antes de usarse o guardarse.
 */

export const AVAILABLE_LANGS = ['es', 'en'] as const;
export type AppLang = (typeof AVAILABLE_LANGS)[number];

export const DEFAULT_LANG: AppLang = 'es';
export const LANG_STORAGE_KEY = 'preferredLanguage';

/**
 * Código de idioma con subetiqueta opcional, con o sin separador: `es`,
 * `es-ES`, `es_ES`, `esES`, `zh-Hant` o región numérica como `es-419`.
 */
const LANG_TAG = /^([a-z]{2})(?:[-_]?[a-z]{2,4}|[-_]\d{3})?$/i;

/**
 * Reduce un código de idioma a uno de los disponibles, o `null` si no
 * corresponde a ninguno.
 */
export function normalizeLang(value: unknown): AppLang | null {
  if (typeof value !== 'string') return null;
  const match = LANG_TAG.exec(value.trim());
  if (!match) return null;
  const base = match[1].toLowerCase();
  return (AVAILABLE_LANGS as readonly string[]).includes(base) ? (base as AppLang) : null;
}

/**
 * Idioma guardado por el usuario, ya saneado: si lo guardado no es válido se
 * borra, y si es válido pero no canónico (`es-ES`) se reescribe como `es`.
 * Devuelve `null` cuando no hay ninguno utilizable.
 */
export function storedLang(storage: Storage | undefined = safeLocalStorage()): AppLang | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(LANG_STORAGE_KEY);
    if (raw === null) return null;
    const lang = normalizeLang(raw);
    if (lang === null) {
      storage.removeItem(LANG_STORAGE_KEY);
    } else if (lang !== raw) {
      storage.setItem(LANG_STORAGE_KEY, lang);
    }
    return lang;
  } catch {
    return null;
  }
}

/** Idioma con el que arrancar antes de conocer el branding del centro. */
export function initialLang(storage?: Storage): AppLang {
  return storedLang(storage) ?? DEFAULT_LANG;
}

function safeLocalStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    // Navegadores con el almacenamiento bloqueado lanzan al acceder.
    return undefined;
  }
}
