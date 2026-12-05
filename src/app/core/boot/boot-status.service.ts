import { Injectable, computed, signal } from '@angular/core';

/**
 * - `pending`: validando la sesión y cargando el perfil.
 * - `ready`: perfil y centro activo listos.
 * - `profile_error`: `/users/me` no respondió tras los reintentos.
 * - `no_tenant`: la cuenta no pertenece a ningún centro.
 */
export type BootStatus = 'pending' | 'ready' | 'profile_error' | 'no_tenant';

/**
 * Estado del arranque, separado de `InitService` para que la UI pueda leerlo
 * sin arrastrar Keycloak (y para poder probarla sin él).
 *
 * Antes, si el arranque fallaba, `authGuard` se quedaba esperando un centro que
 * nunca llegaba y la pantalla quedaba en blanco para siempre. Ahora el fallo
 * tiene un estado y una pantalla con salida.
 */
@Injectable({ providedIn: 'root' })
export class BootStatusService {
  private readonly _status = signal<BootStatus>('pending');
  private readonly _retrying = signal(false);
  private retryHandler: (() => Promise<void>) | null = null;

  readonly status = this._status.asReadonly();
  readonly retrying = this._retrying.asReadonly();
  readonly failed = computed(() => {
    const status = this._status();
    return status === 'profile_error' || status === 'no_tenant';
  });

  set(status: BootStatus): void {
    this._status.set(status);
  }

  /** Lo registra quien sabe rehacer el arranque (`InitService`). */
  onRetry(handler: () => Promise<void>): void {
    this.retryHandler = handler;
  }

  async retry(): Promise<void> {
    if (!this.retryHandler || this._retrying()) return;
    this._retrying.set(true);
    try {
      await this.retryHandler();
    } finally {
      this._retrying.set(false);
    }
  }
}
