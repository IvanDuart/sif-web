import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { Observable, catchError, of, shareReplay } from 'rxjs';

import { ExchangeService } from '../../../core/api/services/exchange.api';
import { ExchangeEquivalentDto, MealExchangeDto } from '../../../core/api/models/exchange.model';
import { BrandingStore } from '../../../core/branding/branding.store';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';

/**
 * Intercambios del paciente: raciones por comida y equivalencias por grupo.
 *
 * Solo se piden si el centro los ofrece a sus pacientes
 * (`branding.patientExchangesEnabled`). Un `403` significa que el centro acaba
 * de desactivarlos: la función se apaga el resto de la sesión, sin enseñar un
 * error. Las respuestas se guardan en memoria: cambian poco y la misma comida se
 * pinta en la dieta, el panel y el diario.
 */
@Injectable({ providedIn: 'root' })
export class PatientExchangesService {
  private readonly api = inject(ExchangeService);
  private readonly branding = inject(BrandingStore);
  private readonly tenantCtx = inject(TenantContextService);

  private readonly revoked = signal(false);
  private readonly mealCache = new Map<string, Observable<MealExchangeDto[]>>();
  private readonly equivalentsCache = new Map<string, Observable<ExchangeEquivalentDto[] | null>>();

  /** El centro ofrece intercambios y el backend no los ha negado en esta sesión. */
  readonly enabled = computed(
    () => this.tenantCtx.isPatient() && this.branding.patientExchangesEnabled() && !this.revoked()
  );

  /** Raciones de una comida del menú; `[]` si no tiene o la función está apagada. */
  mealExchanges(mealId: string): Observable<MealExchangeDto[]> {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!this.enabled() || !tenantId || !mealId) return of([]);
    const key = `${tenantId}:${mealId}`;
    let cached = this.mealCache.get(key);
    if (!cached) {
      cached = this.api.getMealExchanges(tenantId, mealId, true).pipe(
        catchError((error: HttpErrorResponse) => {
          this.onError(error);
          // Un 404 (la comida ya no existe) es «sin raciones»; otro fallo se reintenta.
          if (error.status !== 404) this.mealCache.delete(key);
          return of([] as MealExchangeDto[]);
        }),
        shareReplay(1)
      );
      this.mealCache.set(key, cached);
    }
    return cached;
  }

  /** Equivalencias de un grupo. `null` = no se pudieron cargar (se puede reintentar). */
  equivalents(groupId: string): Observable<ExchangeEquivalentDto[] | null> {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!this.enabled() || !tenantId || !groupId) return of([]);
    const key = `${tenantId}:${groupId}`;
    let cached = this.equivalentsCache.get(key);
    if (!cached) {
      cached = this.api.listEquivalents(tenantId, groupId, true).pipe(
        catchError((error: HttpErrorResponse) => {
          this.onError(error);
          this.equivalentsCache.delete(key);
          return of(error.status === 403 ? [] : null);
        }),
        shareReplay(1)
      );
      this.equivalentsCache.set(key, cached);
    }
    return cached;
  }

  private onError(error: HttpErrorResponse): void {
    if (error.status === 403) this.revoked.set(true);
  }
}
