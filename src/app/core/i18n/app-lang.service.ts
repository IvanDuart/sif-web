import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { MeService } from '../api/services/me.api';
import { AppLang, DEFAULT_LANG, LANG_STORAGE_KEY, normalizeLang, storedLang } from './lang';

@Injectable({ providedIn: 'root' })
export class AppLangService {
  private readonly transloco = inject(TranslocoService);
  private readonly meService = inject(MeService);

  constructor() {
    // El atributo `lang` del documento debe seguir al idioma activo: con un
    // centro en inglés, `<html lang="es">` hace que el lector de pantalla
    // pronuncie el contenido con la fonética equivocada (WCAG 3.1.1).
    this.applyDocumentLang(this.transloco.getActiveLang());
    this.transloco.langChanges$.subscribe((lang) => this.applyDocumentLang(lang));
  }

  /**
   * Activa y recuerda un idioma. Un valor que no corresponda a ningún idioma
   * disponible cae en el idioma por defecto: nunca se guarda tal cual.
   */
  setLang(lang: string): AppLang {
    const safe = normalizeLang(lang) ?? DEFAULT_LANG;
    try {
      localStorage.setItem(LANG_STORAGE_KEY, safe);
    } catch {
      // Sin almacenamiento el idioma dura lo que la pestaña.
    }
    this.transloco.setActiveLang(safe);
    this.applyDocumentLang(safe);
    return safe;
  }

  /**
   * Cambio de idioma elegido por el usuario: lo activa, lo recuerda y lo
   * sincroniza con el backend, que localiza con él notificaciones y avisos.
   */
  chooseLang(lang: string): AppLang {
    const applied = this.setLang(lang);
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';
    this.meService.updateLocale(timezone, applied).subscribe({ error: () => undefined });
    return applied;
  }

  /** Preferencia del usuario, si no la del centro y, en último caso, la de por defecto. */
  resolveInitialLang(brandingDefault?: string | null): AppLang {
    return storedLang() ?? normalizeLang(brandingDefault) ?? DEFAULT_LANG;
  }

  private applyDocumentLang(lang: string): void {
    if (lang) document.documentElement.lang = lang;
  }
}
