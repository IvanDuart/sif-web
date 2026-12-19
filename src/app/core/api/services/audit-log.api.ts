import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { ConfigService } from '../../config/config.service';
import { Page } from '../models/page.model';
import { AuditLogEntry, AuditLogQuery } from '../models/audit.model';

/** `GET /tenant/{id}/audit-log` (T15/T16). Siempre del más reciente al más antiguo. */
@Injectable({ providedIn: 'root' })
export class AuditLogService {
  private readonly http = inject(HttpClient);
  private readonly config = inject(ConfigService);

  search(tenantId: string, query: AuditLogQuery = {}): Observable<Page<AuditLogEntry>> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        params = params.set(key, String(value));
      }
    }
    return this.http.get<Page<AuditLogEntry>>(`${this.config.apiUrl}/tenant/${tenantId}/audit-log`, { params });
  }
}
