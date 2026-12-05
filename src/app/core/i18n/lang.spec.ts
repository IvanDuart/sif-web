import { DEFAULT_LANG, LANG_STORAGE_KEY, initialLang, normalizeLang, storedLang } from './lang';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number { return this.data.size; }
  clear(): void { this.data.clear(); }
  getItem(key: string): string | null { return this.data.has(key) ? this.data.get(key)! : null; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string): void { this.data.delete(key); }
  setItem(key: string, value: string): void { this.data.set(key, value); }
}

describe('lang', () => {
  describe('normalizeLang', () => {
    it('acepta los códigos disponibles tal cual', () => {
      expect(normalizeLang('es')).toBe('es');
      expect(normalizeLang('en')).toBe('en');
    });

    it('reduce variantes con región, mayúsculas o sin separador', () => {
      // `esES` es el valor real que dejaba la app vacía (centro "Pruebas").
      for (const value of ['esES', 'es-ES', 'es_ES', 'ES', ' es ', 'es-419']) {
        expect(normalizeLang(value)).withContext(value).toBe('es');
      }
      expect(normalizeLang('en-GB')).toBe('en');
      expect(normalizeLang('en_us')).toBe('en');
    });

    it('rechaza idiomas no disponibles y valores que no son códigos', () => {
      for (const value of ['fr', 'de-DE', 'spanish', '', 'e', 'es-ES-x', '123']) {
        expect(normalizeLang(value)).withContext(value).toBeNull();
      }
      expect(normalizeLang(null)).toBeNull();
      expect(normalizeLang(undefined)).toBeNull();
      expect(normalizeLang(42)).toBeNull();
    });
  });

  describe('storedLang', () => {
    let storage: MemoryStorage;

    beforeEach(() => {
      storage = new MemoryStorage();
    });

    it('devuelve null si no hay nada guardado', () => {
      expect(storedLang(storage)).toBeNull();
    });

    it('borra un valor guardado inválido para que el fallo no persista', () => {
      storage.setItem(LANG_STORAGE_KEY, 'klingon');
      expect(storedLang(storage)).toBeNull();
      expect(storage.getItem(LANG_STORAGE_KEY)).toBeNull();
    });

    it('reescribe un valor válido pero no canónico', () => {
      storage.setItem(LANG_STORAGE_KEY, 'esES');
      expect(storedLang(storage)).toBe('es');
      expect(storage.getItem(LANG_STORAGE_KEY)).toBe('es');
    });

    it('deja intacto un valor ya canónico', () => {
      storage.setItem(LANG_STORAGE_KEY, 'en');
      expect(storedLang(storage)).toBe('en');
      expect(storage.getItem(LANG_STORAGE_KEY)).toBe('en');
    });

    it('no lanza si el almacenamiento falla', () => {
      spyOn(storage, 'getItem').and.throwError('SecurityError');
      expect(storedLang(storage)).toBeNull();
    });
  });

  it('initialLang cae en el idioma por defecto', () => {
    const storage = new MemoryStorage();
    expect(initialLang(storage)).toBe(DEFAULT_LANG);
    storage.setItem(LANG_STORAGE_KEY, 'en-US');
    expect(initialLang(storage)).toBe('en');
  });
});
