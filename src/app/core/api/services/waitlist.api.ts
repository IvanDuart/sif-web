import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

import { ConfigService } from '../../config/config.service';
import {
  CreateWaitlistOfferRequest,
  WaitlistEntryDto,
  WaitlistEntryRequest,
  WaitlistEntryStatus,
  WaitlistOfferDto,
  WaitlistOfferStatus,
} from '../models/waitlist.model';

/**
 * Lista de espera (P10): `/tenant/{id}/appointments/waitlist`.
 *
 * El backend decide qué ve cada uno: el staff (`MANAGE_APPOINTMENTS`) trabaja
 * con todo el centro y el paciente solo con lo suyo, con los mismos endpoints.
 */
@Injectable({ providedIn: 'root' })
export class WaitlistService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private base(tenantId: string): string {
    return `${this.configService.apiUrl}/tenant/${tenantId}/appointments/waitlist`;
  }

  /** Entradas (por defecto `WAITING`) por orden de llegada. */
  list(tenantId: string, status?: WaitlistEntryStatus, patientId?: string): Observable<WaitlistEntryDto[]> {
    let params = new HttpParams();
    if (status) params = params.set('status', status);
    if (patientId) params = params.set('patientId', patientId);
    return this.http.get<WaitlistEntryDto[]>(this.base(tenantId), { params });
  }

  create(tenantId: string, request: WaitlistEntryRequest): Observable<WaitlistEntryDto> {
    return this.http.post<WaitlistEntryDto>(this.base(tenantId), request);
  }

  update(tenantId: string, entryId: string, request: WaitlistEntryRequest): Observable<WaitlistEntryDto> {
    return this.http.put<WaitlistEntryDto>(`${this.base(tenantId)}/${entryId}`, request);
  }

  /** Sale de la lista de espera. */
  remove(tenantId: string, entryId: string): Observable<void> {
    return this.http.delete<void>(`${this.base(tenantId)}/${entryId}`);
  }

  /** Staff: entradas en espera que encajan con el hueco. */
  candidates(tenantId: string, nutritionistId: string, startTime: string, endTime: string): Observable<WaitlistEntryDto[]> {
    const params = new HttpParams()
      .set('nutritionistId', nutritionistId)
      .set('startTime', startTime)
      .set('endTime', endTime);
    return this.http.get<WaitlistEntryDto[]>(`${this.base(tenantId)}/candidates`, { params });
  }

  /** Staff: ofrece el hueco a las entradas elegidas. */
  offer(tenantId: string, request: CreateWaitlistOfferRequest): Observable<WaitlistOfferDto> {
    return this.http.post<WaitlistOfferDto>(`${this.base(tenantId)}/offers`, request);
  }

  /** Staff: ofertas cuyo hueco termina después de `since` (por defecto, últimos 30 días). */
  offers(tenantId: string, status?: WaitlistOfferStatus, since?: string): Observable<WaitlistOfferDto[]> {
    let params = new HttpParams();
    if (status) params = params.set('status', status);
    if (since) params = params.set('since', since);
    return this.http.get<WaitlistOfferDto[]>(`${this.base(tenantId)}/offers`, { params });
  }

  withdraw(tenantId: string, offerId: string): Observable<WaitlistOfferDto> {
    return this.http.post<WaitlistOfferDto>(`${this.base(tenantId)}/offers/${offerId}/withdraw`, {});
  }

  /** Paciente: ofertas pendientes de su respuesta. */
  myOffers(tenantId: string): Observable<WaitlistOfferDto[]> {
    return this.http.get<WaitlistOfferDto[]>(`${this.base(tenantId)}/offers/mine`);
  }

  /** Paciente: el primero que acepta se queda la cita; `409` si ya no está disponible. */
  accept(tenantId: string, offerId: string): Observable<WaitlistOfferDto> {
    return this.http.post<WaitlistOfferDto>(`${this.base(tenantId)}/offers/${offerId}/accept`, {});
  }

  decline(tenantId: string, offerId: string): Observable<void> {
    return this.http.post<void>(`${this.base(tenantId)}/offers/${offerId}/decline`, {});
  }
}
