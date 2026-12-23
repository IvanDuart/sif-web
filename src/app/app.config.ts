import { ApplicationConfig, provideZoneChangeDetection, APP_INITIALIZER, LOCALE_ID, computed, inject, signal } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import localeEn from '@angular/common/locales/en';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import {provideTaiga, tuiAssetsPathProvider, tuiButtonOptionsProvider, tuiDateFormatProvider, tuiTextfieldOptionsProvider, tuiValidationErrorsProvider} from '@taiga-ui/core';
import { NG_EVENT_PLUGINS } from '@taiga-ui/event-plugins';
import { TuiConfirmService, tuiToastOptionsProvider } from '@taiga-ui/kit';
import { TUI_LANGUAGE, TUI_SPANISH_LANGUAGE, TUI_ENGLISH_LANGUAGE } from '@taiga-ui/i18n';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';

import { routes } from './app.routes';
import { environment } from '../environments/environment';
import { authInterceptor } from './core/auth/auth.interceptor';
import { assistantWriteInterceptor } from './features/assistant/copilot/assistant-write.interceptor';
import { billingInterceptor } from './core/http/billing.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { loadingInterceptor } from './core/http/loading.interceptor';
import { mascotWritesInterceptor } from './features/assistant/mascot/mascot-writes.interceptor';
import { getKeycloakProvider } from './core/auth/keycloak.config';
import { provideTransloco, TranslocoService } from '@jsverse/transloco';
import { TranslocoHttpLoader } from './core/i18n/transloco-loader';
import { AVAILABLE_LANGS, DEFAULT_LANG, initialLang } from './core/i18n/lang';

import { ThemeService } from './core/branding/theme.service';
import {InitService} from './core/auth/init.service';

registerLocaleData(localeEs, 'es');
registerLocaleData(localeEn, 'en');

function initializeApp(theme: ThemeService) {
  return async () => {
    theme.init();
  };
}

function provideTuiValidationErrors() {
  const transloco = inject(TranslocoService);
  const lang = toSignal(transloco.langChanges$, { initialValue: transloco.getActiveLang() });
  const msg = (key: string, params?: Record<string, unknown>) =>
    computed(() => { lang(); return transloco.translate(key, params); });

  return {
    required: msg('validation.required'),
    email: msg('validation.email'),
    min: ({ min }: { min: number }) => msg('validation.min', { min }),
    max: ({ max }: { max: number }) => msg('validation.max', { max }),
    minlength: ({ requiredLength }: { requiredLength: number }) => msg('validation.minlength', { length: requiredLength }),
    maxlength: ({ requiredLength }: { requiredLength: number }) => msg('validation.maxlength', { length: requiredLength }),
  };
}

function provideTuiLanguage(transloco: TranslocoService) {
  const activeLang = transloco.getActiveLang();
  return toSignal(
    transloco.langChanges$.pipe(
      map(lang => lang === 'en' ? TUI_ENGLISH_LANGUAGE : TUI_SPANISH_LANGUAGE)
    ),
    { initialValue: activeLang === 'en' ? TUI_ENGLISH_LANGUAGE : TUI_SPANISH_LANGUAGE }
  );
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(
      withFetch(),
      // El de la mascota va el último: solo mira lo que ya pasó por los demás.
      withInterceptors([
        authInterceptor,
        // Antes del de errores: marca la petición al salir, y así la marca
        // está puesta pase lo que pase después.
        assistantWriteInterceptor,
        // Antes del de errores: el 403 de un centro suspendido trae las
        // cabeceras `X-Billing-*`, y conviene haberlas leído ya cuando el
        // interceptor de errores decida a dónde mandar al usuario.
        billingInterceptor,
        errorInterceptor,
        loadingInterceptor,
        mascotWritesInterceptor,
      ])
    ),
    // Los iconos SVG de Taiga se sirven desde los assets locales (angular.json
    // copia `node_modules/@taiga-ui/icons/src` a `assets/taiga-ui/icons`).
    // Apuntar al CDN de taiga-ui.dev hacía que, si el navegador no puede
    // alcanzarlo (sin red, bloqueadores, proxy), TODOS los iconos de Taiga
    // —flechas del calendario, X de los diálogos…— apareciesen en blanco.
    tuiAssetsPathProvider('assets/taiga-ui/icons'),
    provideAnimationsAsync(),
    NG_EVENT_PLUGINS,
    provideTaiga({
      fontScaling: true,
      scrollbars: 'native',
    }),
    tuiToastOptionsProvider({
      block: 'end',
      inline: 'center',
    }),
    // Talla por defecto de los controles (Guía §6): Taiga trae `l` (56 px),
    // que sobredimensiona formularios y buscadores. `m` mide 40 px
    // (--tui-height-m en styles.less); `s` y `l` se piden explícitamente.
    tuiTextfieldOptionsProvider({ size: signal('m') }),
    tuiButtonOptionsProvider({ size: 'm' }),
    tuiValidationErrorsProvider(provideTuiValidationErrors),
    getKeycloakProvider(),
    {
      provide: APP_INITIALIZER,
      useFactory: initializeApp,
      multi: true,
      deps: [ThemeService, InitService]
    },
    provideTransloco({
      config: {
        availableLangs: [...AVAILABLE_LANGS],
        // Saneado: un valor guardado inválido dejaba la app sin traducciones.
        defaultLang: initialLang(),
        // Si un idioma no carga, o le falta una clave, se usa el español en
        // lugar de pintar la clave en crudo o la pantalla vacía.
        fallbackLang: DEFAULT_LANG,
        missingHandler: { useFallbackTranslation: true },
        reRenderOnLangChange: true,
        prodMode: environment.production
      },
      loader: TranslocoHttpLoader
    }),
    {
      provide: LOCALE_ID,
      useFactory: () => initialLang()
    },
    {
      provide: TUI_LANGUAGE,
      useFactory: provideTuiLanguage,
      deps: [TranslocoService]
    },
    TuiConfirmService,
    // Los selectores de fecha escriben `21/11/2026`, como se escribe en España,
    // en lugar del `21.11.2026` por defecto de Taiga.
    tuiDateFormatProvider({ mode: 'dd/mm/yyyy', separator: '/' })
  ]
};
