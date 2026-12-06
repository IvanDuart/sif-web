import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable } from 'rxjs';

import { ConfigService } from '../../config/config.service';
import { IGNORE_FORBIDDEN, SILENT_ERROR } from '../../http/http-context.tokens';
import { idempotencyHeaders } from '../idempotency';
import {
  FormAnswers,
  FormAssignmentDetail,
  FormAssignmentRequest,
  FormAssignmentStatus,
  FormAssignmentSummary,
  FormTemplateDetail,
  FormTemplateRequest,
  FormTemplateSummary,
} from '../models/form.model';

/**
 * Formularios y cuestionarios versionados (Fase 1C · C2).
 *
 * Las rutas de plantillas y de envío/cancelación exigen `MANAGE_FORMS`; las de
 * consulta del paciente, `VIEW_FORMS` o ser el propio paciente.
 */
@Injectable({ providedIn: 'root' })
export class FormService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private endpoint(tenantId: string): string {
    return `${this.configService.apiUrl}/tenant/${tenantId}`;
  }

  /** Plantillas con su última versión. */
  listTemplates(tenantId: string): Observable<FormTemplateSummary[]> {
    return this.http.get<FormTemplateSummary[]>(`${this.endpoint(tenantId)}/forms`);
  }

  /** Crea la plantilla y su versión 1 (`201`). */
  createTemplate(tenantId: string, request: FormTemplateRequest): Observable<FormTemplateDetail> {
    return this.http.post<FormTemplateDetail>(`${this.endpoint(tenantId)}/forms`, request);
  }

  /** Última versión, con esquema. */
  getTemplate(tenantId: string, formId: string): Observable<FormTemplateDetail> {
    return this.http.get<FormTemplateDetail>(`${this.endpoint(tenantId)}/forms/${formId}`);
  }

  /** Nombre y descripción en el sitio; si cambia el esquema se crea la versión `n+1`. */
  updateTemplate(
    tenantId: string,
    formId: string,
    request: FormTemplateRequest
  ): Observable<FormTemplateDetail> {
    return this.http.put<FormTemplateDetail>(`${this.endpoint(tenantId)}/forms/${formId}`, request);
  }

  /** Una plantilla inactiva no se puede enviar (`409 error.form_inactive`). */
  setTemplateActive(
    tenantId: string,
    formId: string,
    active: boolean
  ): Observable<FormTemplateDetail> {
    return this.http.patch<FormTemplateDetail>(
      `${this.endpoint(tenantId)}/forms/${formId}/active`,
      { active }
    );
  }

  /**
   * Envía un formulario a un paciente (`201`). `silent` deja el error al
   * llamante, que traduce los `409 error.form_patient_not_active` y compañía.
   */
  assign(
    tenantId: string,
    userId: string,
    request: FormAssignmentRequest,
    silent = false
  ): Observable<FormAssignmentSummary> {
    return this.http.post<FormAssignmentSummary>(
      `${this.endpoint(tenantId)}/users/${userId}/form-assignments`,
      request,
      silent ? { context: new HttpContext().set(SILENT_ERROR, true) } : {}
    );
  }

  /**
   * Asignaciones de un paciente, más reciente primero. `silent` para avisos
   * secundarios (la tarjeta del panel) que se ocultan si fallan.
   */
  listAssignments(
    tenantId: string,
    userId: string,
    status?: FormAssignmentStatus,
    silent = false
  ): Observable<FormAssignmentSummary[]> {
    const url = `${this.endpoint(tenantId)}/users/${userId}/form-assignments`;
    return this.http.get<FormAssignmentSummary[]>(url, {
      params: status ? { status } : {},
      ...(silent ? { context: new HttpContext().set(SILENT_ERROR, true).set(IGNORE_FORBIDDEN, true) } : {}),
    });
  }

  /** Resumen + esquema **de la versión asignada** + respuesta. */
  getAssignment(tenantId: string, assignmentId: string): Observable<FormAssignmentDetail> {
    return this.http.get<FormAssignmentDetail>(
      `${this.endpoint(tenantId)}/form-assignments/${assignmentId}`
    );
  }

  /**
   * Solo `PENDING`; si no lo está, `409 error.form_assignment_not_pending`.
   * `silent` deja el mensaje al llamante para traducir el código.
   */
  cancelAssignment(tenantId: string, assignmentId: string, silent = false): Observable<FormAssignmentDetail> {
    return this.http.patch<FormAssignmentDetail>(
      `${this.endpoint(tenantId)}/form-assignments/${assignmentId}/cancel`,
      {},
      silent ? { context: new HttpContext().set(SILENT_ERROR, true) } : {}
    );
  }

  /**
   * El paciente envía sus respuestas (`201`, devuelve el detalle ya
   * completado). Silencioso: la pantalla traduce el `400` a la pregunta que
   * falla, el `409` de «ya no está pendiente» y el `403` (en pausa o de alta)
   * sin sacar al paciente de la pantalla. La clave de idempotencia se
   * reutiliza en los reintentos para no crear dos respuestas.
   */
  submitResponse(
    tenantId: string,
    assignmentId: string,
    answers: FormAnswers,
    idempotencyKey: string
  ): Observable<FormAssignmentDetail> {
    return this.http.post<FormAssignmentDetail>(
      `${this.endpoint(tenantId)}/form-assignments/${assignmentId}/response`,
      { answers },
      { headers: idempotencyHeaders(idempotencyKey), context: new HttpContext().set(SILENT_ERROR, true).set(IGNORE_FORBIDDEN, true) }
    );
  }
}
