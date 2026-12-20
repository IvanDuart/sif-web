import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  CalendarNoteDto,
  CalendarNoteSeriesDto,
  CalendarNoteSeriesPreviewDto,
  CalendarNoteSeriesPreviewRequest,
  CalendarNoteType,
  CreateCalendarNoteSeriesRequest,
  CreateCalendarNoteRequest,
  UpdateCalendarNoteRequest,
} from '../models/calendar-note.model';
import { DEFAULT_PAGE_SIZE, Page } from '../models/page.model';
import { ConfigService } from '../../config/config.service';
import { idempotencyHeaders } from '../idempotency';

@Injectable({ providedIn: 'root' })
export class CalendarNoteService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private get baseUrl(): string {
    return this.configService.apiUrl;
  }

  /**
   * Devuelve **solo las entradas propias** del autor, ordenadas por `startTime`
   * ascendente.
   *
   * Dos matices que vienen del backend:
   * - El filtro es por **solapamiento, no por contención** (`endTime > from AND
   *   startTime < to`), así que el resultado desborda el rango pedido: unas
   *   vacaciones del 28/oct al 5/nov salen al pedir noviembre. Hay que recortar
   *   en cliente al rango visible en lugar de asumir que `startTime` cae dentro.
   * - El listado está paginado (`PagedModel`, 50 por defecto): si el rango
   *   tiene más entradas hay que pedir páginas adicionales.
   */
  list(
    tenantId: string,
    from?: string,
    to?: string,
    type?: CalendarNoteType,
    page = 0,
    size = DEFAULT_PAGE_SIZE,
    sort: string[] = ['startTime,ASC']
  ): Observable<Page<CalendarNoteDto>> {
    let params = new HttpParams()
      .set('page', page.toString())
      .set('size', size.toString());
    sort.forEach(value => params = params.append('sort', value));
    if (from) params = params.set('from', from);
    if (to) params = params.set('to', to);
    if (type) params = params.set('type', type);

    return this.http.get<Page<CalendarNoteDto>>(
      `${this.baseUrl}/tenant/${tenantId}/calendar-notes`,
      { params }
    );
  }

  getById(tenantId: string, noteId: string): Observable<CalendarNoteDto> {
    return this.http.get<CalendarNoteDto>(`${this.baseUrl}/tenant/${tenantId}/calendar-notes/${noteId}`);
  }

  create(tenantId: string, request: CreateCalendarNoteRequest): Observable<CalendarNoteDto> {
    return this.http.post<CalendarNoteDto>(`${this.baseUrl}/tenant/${tenantId}/calendar-notes`, request);
  }

  update(tenantId: string, noteId: string, request: UpdateCalendarNoteRequest): Observable<CalendarNoteDto> {
    return this.http.put<CalendarNoteDto>(`${this.baseUrl}/tenant/${tenantId}/calendar-notes/${noteId}`, request);
  }

  /** Calcula las fechas de una serie sin crearla. */
  previewSeries(tenantId: string, request: CalendarNoteSeriesPreviewRequest): Observable<CalendarNoteSeriesPreviewDto> {
    return this.http.post<CalendarNoteSeriesPreviewDto>(
      `${this.baseUrl}/tenant/${tenantId}/calendar-notes/series/preview`, request);
  }

  /** Crea la serie con las fechas elegidas. La clave evita duplicarla si se reintenta. */
  createSeries(
    tenantId: string,
    request: CreateCalendarNoteSeriesRequest,
    idempotencyKey: string
  ): Observable<CalendarNoteSeriesDto> {
    return this.http.post<CalendarNoteSeriesDto>(
      `${this.baseUrl}/tenant/${tenantId}/calendar-notes/series`, request,
      { headers: idempotencyHeaders(idempotencyKey) });
  }

  /** Serie con su regla y las notas que existen. Para precargar «esta y las siguientes». */
  getSeries(tenantId: string, seriesId: string): Observable<CalendarNoteSeriesDto> {
    return this.http.get<CalendarNoteSeriesDto>(
      `${this.baseUrl}/tenant/${tenantId}/calendar-notes/series/${seriesId}`);
  }

  /**
   * Sustituye la entrada y las siguientes de su serie por las fechas nuevas
   * (mismo cuerpo que crear). Si había entradas anteriores la serie se parte y
   * la respuesta trae el `id` nuevo.
   */
  updateFollowing(
    tenantId: string,
    noteId: string,
    request: CreateCalendarNoteSeriesRequest
  ): Observable<CalendarNoteSeriesDto> {
    return this.http.put<CalendarNoteSeriesDto>(
      `${this.baseUrl}/tenant/${tenantId}/calendar-notes/${noteId}/following`, request);
  }

  /** Borra la entrada y las siguientes de su serie. Devuelve cuántas se borraron. */
  deleteFollowing(tenantId: string, noteId: string): Observable<{ deleted: number }> {
    return this.http.delete<{ deleted: number }>(
      `${this.baseUrl}/tenant/${tenantId}/calendar-notes/${noteId}/following`);
  }

  /** Borrado **físico**, no lógico: no hay papelera ni restauración. */
  delete(tenantId: string, noteId: string): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/tenant/${tenantId}/calendar-notes/${noteId}`);
  }
}
