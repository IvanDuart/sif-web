import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import {
  BodyCompositionReport,
  BodyMeasurementDto,
  CreateBodyMeasurementRequest,
  MeasurementHistoryDto,
  UpdateBodyMeasurementRequest
} from '../models/body-measurement.model';
import { Page } from '../models/page.model';
import { idempotencyHeaders } from '../idempotency';
import {ConfigService} from '../../config/config.service';
import { IGNORE_NOT_FOUND } from '../../http/error.interceptor';

@Injectable({ providedIn: 'root' })
export class BodyMeasurementService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private get baseUrl(): string {
    return this.configService.apiUrl;
  }

  private endpoint(tenantId: string, userId: string): string {
    return `${this.baseUrl}/tenant/${tenantId}/users/${userId}/measurements`;
  }

  list(
    tenantId: string,
    userId: string,
    page = 0,
    size = 20,
    sort: string[] = ['measuredAt,desc'],
    pendingReview = false
  ): Observable<Page<BodyMeasurementDto>> {
    let params = new HttpParams()
      .set('page', page.toString())
      .set('size', size.toString());
    sort.forEach(s => params = params.append('sort', s));
    // Solo se envía cuando se piden las pendientes: omitido = todas.
    if (pendingReview) params = params.set('pendingReview', 'true');
    return this.http.get<Page<BodyMeasurementDto>>(this.endpoint(tenantId, userId), { params });
  }

  getLatest(tenantId: string, userId: string): Observable<BodyMeasurementDto | null> {
    return this.http.get<BodyMeasurementDto>(
      `${this.endpoint(tenantId, userId)}/latest`,
      { observe: 'response' }
    ).pipe(
      map((response: HttpResponse<BodyMeasurementDto>) => {
        if (response.status === 204) return null;
        return response.body;
      })
    );
  }

  getEvolution(tenantId: string, userId: string): Observable<MeasurementHistoryDto> {
    return this.http.get<MeasurementHistoryDto>(`${this.endpoint(tenantId, userId)}/evolution`);
  }

  /** Crea una medición; admite `Idempotency-Key` para reintentos seguros. */
  create(
    tenantId: string,
    userId: string,
    request: CreateBodyMeasurementRequest,
    idempotencyKey?: string
  ): Observable<BodyMeasurementDto> {
    return this.http.post<BodyMeasurementDto>(this.endpoint(tenantId, userId), request, {
      headers: idempotencyHeaders(idempotencyKey),
    });
  }

  update(
    tenantId: string,
    userId: string,
    measurementId: string,
    request: UpdateBodyMeasurementRequest
  ): Observable<BodyMeasurementDto> {
    return this.http.put<BodyMeasurementDto>(
      `${this.endpoint(tenantId, userId)}/${measurementId}`,
      request
    );
  }

  calculateComposition(tenantId: string, userId: string): Observable<BodyCompositionReport> {
    return this.http.post<BodyCompositionReport>(
      `${this.baseUrl}/tenant/${tenantId}/users/${userId}/measurements/calculate-composition`,
      {}
    );
  }

  delete(tenantId: string, userId: string, measurementId: string): Observable<void> {
    return this.http.delete<void>(`${this.endpoint(tenantId, userId)}/${measurementId}`);
  }

  /**
   * Marca como revisada una medición introducida por el paciente (staff con
   * `MANAGE_USER`). Idempotente: revisar dos veces devuelve el mismo DTO.
   */
  reviewMeasurement(
    tenantId: string,
    userId: string,
    measurementId: string
  ): Observable<BodyMeasurementDto> {
    return this.http.post<BodyMeasurementDto>(
      `${this.endpoint(tenantId, userId)}/${measurementId}/review`,
      {}
    );
  }

  downloadCompositionPdf(tenantId: string, userId: string): Observable<Blob> {
    return this.http.get(`${this.endpoint(tenantId, userId)}/pdf`, {
      responseType: 'blob',
      context: new HttpContext().set(IGNORE_NOT_FOUND, true)
    });
  }
}
