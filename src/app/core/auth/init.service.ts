import { effect, inject, Injectable } from '@angular/core';
import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { AuthService } from './auth.service';
import Keycloak from 'keycloak-js';
import { Router } from '@angular/router';
import { KEYCLOAK_EVENT_SIGNAL, KeycloakEventType, ReadyArgs, typeEventArgs } from 'keycloak-angular';
import { AppUserDto } from '../api/models/user.model';
import { firstValueFrom, timeout, TimeoutError } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import {ConfigService} from '../config/config.service';
import {environment} from '../../../environments/environment';
import { BootStatus, BootStatusService } from '../boot/boot-status.service';
import { SILENT_ERROR } from '../http/http-context.tokens';

/** Esperas entre intentos de `/users/me`: tres intentos en total. */
const PROFILE_RETRY_DELAYS_MS = [1000, 3000];
/** Una petición colgada cuenta como fallo, para poder reintentarla. */
const PROFILE_TIMEOUT_MS = 15000;

/** Fallos que pueden arreglarse solos: sin red, timeout, saturación o error del servidor. */
function isTransient(error: unknown): boolean {
  if (error instanceof TimeoutError) return true;
  if (error instanceof HttpErrorResponse) {
    return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
  }
  return false;
}

@Injectable({
  providedIn: 'root'
})
export class InitService {
  readonly #router = inject(Router);
  readonly #http = inject(HttpClient);
  readonly #keycloak = inject(Keycloak);
  readonly #authService = inject(AuthService);
  readonly #configService = inject(ConfigService);
  readonly #transloco = inject(TranslocoService);
  readonly #boot = inject(BootStatusService);
  #loadingProfile = false;

  private get baseUrl(): string {
    return this.#configService.apiUrl;
  }

  constructor() {
    const keycloakSignal = inject(KEYCLOAK_EVENT_SIGNAL);
    this.#boot.onRetry(() => this.postLoginActions());
    effect(async () => {
      const event = keycloakSignal();
      if (event.type === KeycloakEventType.Ready) {
        const isAuthenticated = typeEventArgs<ReadyArgs>(event.args);
        if (isAuthenticated) {
          await this.postLoginActions();
        } else if (!this.isSandboxPreview()) {
          this.#keycloak.login();
        }
      } else if (event.type === KeycloakEventType.AuthSuccess) {
        await this.postLoginActions();
      }
    });
  }

  /** El bypass de Keycloak de `/sandbox` sólo aplica en desarrollo. */
  private isSandboxPreview(): boolean {
    return !environment.production
      && globalThis.location.pathname.startsWith('/sandbox');
  }

  private async postLoginActions(): Promise<void> {
    // `Ready` y `AuthSuccess` pueden llegar seguidos: un solo arranque a la vez.
    if (this.#loadingProfile) return;
    this.#loadingProfile = true;
    try {
      const user = await this.loadProfile();

      if (!user?.id) {
        throw new Error('User profile not found after login.');
      }

      this.#authService.user.set(user);
      if (!this.setActiveTenant(user)) {
        this.fail('no_tenant');
        return;
      }
      this.#boot.set('ready');
      await this.syncLocale();

      const currentPath = globalThis.location.pathname;
      if (currentPath === "/" || currentPath === "/login") {
        this.navigateSafe(['/dashboard'], true);
      }
    } catch (error) {
      console.error('Failed to validate user profile:', error);
      this.fail('profile_error');
    } finally {
      this.#loadingProfile = false;
    }
  }

  /**
   * Un fallo antes de arrancar se muestra con su pantalla. Si la app ya estaba
   * funcionando (p. ej. un `AuthSuccess` posterior), se conserva el perfil que
   * había en lugar de tapar la pantalla.
   */
  private fail(status: Exclude<BootStatus, 'pending' | 'ready'>): void {
    if (this.#boot.status() !== 'ready') {
      this.#boot.set(status);
    }
  }

  /** `/users/me` con reintentos ante fallos transitorios. */
  private async loadProfile(): Promise<AppUserDto> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.getUserValidate();
      } catch (error) {
        const delay = PROFILE_RETRY_DELAYS_MS[attempt];
        if (delay === undefined || !isTransient(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  private async getUserValidate(): Promise<AppUserDto> {
    const url = `${this.baseUrl}/users/me`;
    // Sin toast: si fallan todos los intentos, la pantalla de arranque explica
    // qué ha pasado y ofrece reintentar.
    const context = new HttpContext().set(SILENT_ERROR, true);
    return firstValueFrom(
      this.#http.get<AppUserDto>(url, { context }).pipe(timeout(PROFILE_TIMEOUT_MS))
    );
  }

  /**
   * Sincroniza la zona horaria y el idioma del dispositivo para que el backend
   * pueda localizar las notificaciones push. Un fallo aquí nunca debe bloquear
   * el login.
   */
  private async syncLocale(): Promise<void> {
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';
    const language = this.#transloco.getActiveLang() || 'es';
    try {
      await firstValueFrom(
        this.#http.patch(`${this.baseUrl}/users/me/locale`, { timezone, language })
      );
    } catch {
      // Sin locale el usuario puede seguir usando la aplicación.
    }
  }

  /**
   * Un superadministrador tiene acceso a todos los centros sin ser miembro de
   * ninguno, así que `memberships` le llega vacío: su centro activo se rehace
   * desde `localStorage` y, si no hay ninguno guardado, `authGuard` lo manda a
   * la pantalla de selección. Para el resto de usuarios nada cambia.
   *
   * Devuelve `false` si la cuenta no tiene ningún centro con el que arrancar.
   */
  private setActiveTenant(user: AppUserDto): boolean {
    const memberships = user.memberships;
    if (memberships && memberships.length > 0) {
      const prevTenantId = localStorage.getItem("active-tenant");
      const activeTenant = memberships.find(({ tenantId }) => tenantId === prevTenantId) ?? memberships[0];
      this.#authService.selectedTenant.set(activeTenant);
    } else if (user.superAdmin) {
      const remembered = this.#authService.restoreSuperAdminTenant();
      if (remembered) {
        this.#authService.selectedTenant.set(remembered);
      }
    } else {
      // Sin centros no hay nada que pintar: antes el resolver de branding
      // cancelaba la navegación y la pantalla se quedaba en blanco.
      return false;
    }
    this.#authService.isTenantLoaded$.next(true);
    return true;
  }

  private navigateSafe(link?: readonly string[], replaceUrl = false): void {
    if (link?.length) {
      this.#router.navigate([...link], { replaceUrl });
    }
  }
}
