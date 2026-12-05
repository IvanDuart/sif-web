import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';
import { TenantBrandingService } from '../api/services/tenant-branding.api';
import { ThemeService } from './theme.service';
import { BrandingStore } from './branding.store';
import { AppLangService } from '../i18n/app-lang.service';
import { TenantBrandingDto } from '../api/models/branding.model';
import { tap, EMPTY, catchError, of } from 'rxjs';
import { AuthService } from '../auth/auth.service';

export const brandingResolver: ResolveFn<TenantBrandingDto | null> = () => {
  const api = inject(TenantBrandingService);
  const themeService = inject(ThemeService);
  const appLangService = inject(AppLangService);
  const authService = inject(AuthService);
  const brandingStore = inject(BrandingStore);

  const tenantId = authService.selectedTenant()?.tenantId;

  if (!tenantId) {
    return EMPTY;
  }

  return api.getBranding(tenantId).pipe(
    tap(branding => {
      brandingStore.setBranding(branding);
      if (branding.primaryColor) {
        themeService.setPrimary(branding.primaryColor);
      }
      const finalLang = appLangService.resolveInitialLang(branding.defaultLanguage);
      appLangService.setLang(finalLang);
    }),
    // Sin branding la app sigue siendo usable con la marca por defecto. Un
    // error aquí cancelaba la navegación y dejaba la pantalla en blanco; el
    // interceptor de errores ya avisa con un toast.
    catchError((error) => {
      console.error('Failed to load tenant branding:', error);
      appLangService.setLang(appLangService.resolveInitialLang());
      return of(null);
    })
  );
};
