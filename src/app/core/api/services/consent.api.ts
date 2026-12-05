import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable } from 'rxjs';

import { ConfigService } from '../../config/config.service';
import { SILENT_ERROR } from '../../http/http-context.tokens';
import {
  ConsentCurrent,
  ConsentDocument,
  ConsentDocumentRequest,
  PatientConsent,
} from '../models/consent.model';

/**
 * Consentimiento RGPD por centro (Fase 1C · C1).
 *
 * Las rutas de gestión (`consent-documents`) exigen `MANAGE_CONSENT` (ADMIN);
 * `consents` de un usuario exige `VIEW_CONSENT` (ADMIN y NUTRITIONIST) o ser
 * el propio usuario. Los endpoints de paciente (`/consent/**`) los usan la app
 * y la web (`consentGuard`, página `/consent` y «Mi perfil») cuando quien
 * navega es paciente.
 */
@Injectable({ providedIn: 'root' })
export class ConsentService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private endpoint(tenantId: string): string {
    return `${this.configService.apiUrl}/tenant/${tenantId}`;
  }

  /** Versiones del centro, la más reciente primero. */
  listDocuments(tenantId: string): Observable<ConsentDocument[]> {
    return this.http.get<ConsentDocument[]>(`${this.endpoint(tenantId)}/consent-documents`);
  }

  /** Crea un borrador (`201`). */
  createDocument(tenantId: string, request: ConsentDocumentRequest): Observable<ConsentDocument> {
    return this.http.post<ConsentDocument>(`${this.endpoint(tenantId)}/consent-documents`, request);
  }

  /** Solo se puede editar mientras es borrador (`409` si no lo es). */
  updateDocument(
    tenantId: string,
    docId: string,
    request: ConsentDocumentRequest
  ): Observable<ConsentDocument> {
    return this.http.put<ConsentDocument>(
      `${this.endpoint(tenantId)}/consent-documents/${docId}`,
      request
    );
  }

  /** Publica el borrador y retira el publicado anterior. */
  publishDocument(tenantId: string, docId: string): Observable<ConsentDocument> {
    return this.http.post<ConsentDocument>(
      `${this.endpoint(tenantId)}/consent-documents/${docId}/publish`,
      {}
    );
  }

  /** Documento vigente + si el usuario actual (paciente) ya lo aceptó. */
  getCurrent(tenantId: string, silent = false): Observable<ConsentCurrent> {
    return this.http.get<ConsentCurrent>(
      `${this.endpoint(tenantId)}/consent/current`,
      silent ? { context: new HttpContext().set(SILENT_ERROR, true) } : {}
    );
  }

  /** Aceptación idempotente que deja el error al llamante (versión desfasada). */
  acceptSilently(tenantId: string, docId: string): Observable<PatientConsent> {
    return this.http.post<PatientConsent>(
      `${this.endpoint(tenantId)}/consent/${docId}/accept`,
      {},
      { context: new HttpContext().set(SILENT_ERROR, true) }
    );
  }

  /** Aceptación idempotente. `409 error.consent_version_outdated` si ya no es la vigente. */
  accept(tenantId: string, docId: string): Observable<PatientConsent> {
    return this.http.post<PatientConsent>(`${this.endpoint(tenantId)}/consent/${docId}/accept`, {});
  }

  /** Revoca la aceptación vigente; devuelve las filas revocadas. */
  revoke(tenantId: string): Observable<PatientConsent[]> {
    return this.http.post<PatientConsent[]>(`${this.endpoint(tenantId)}/consent/revoke`, {});
  }

  /** Historial de un paciente, más reciente primero, incluidas las revocaciones. */
  listUserConsents(tenantId: string, userId: string): Observable<PatientConsent[]> {
    return this.http.get<PatientConsent[]>(`${this.endpoint(tenantId)}/users/${userId}/consents`);
  }
}
