import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  ScheduleDto,
  CreateScheduleRequest,
  TenantScheduleAssignmentDto,
  CreateScheduleAssignmentRequest,
} from '../models/schedule.model';
import {ConfigService} from '../../config/config.service';

@Injectable({ providedIn: 'root' })
export class ScheduleService {
  private readonly configService = inject(ConfigService);
  private readonly http = inject(HttpClient);

  private get baseUrl(): string {
    return this.configService.apiUrl;
  }

  private endpoint(tenantId: string): string {
    return `${this.baseUrl}/tenant/${tenantId}/schedules`;
  }

  getAll(tenantId: string): Observable<ScheduleDto[]> {
    return this.http.get<ScheduleDto[]>(this.endpoint(tenantId));
  }

  getById(tenantId: string, scheduleId: string): Observable<ScheduleDto> {
    return this.http.get<ScheduleDto>(`${this.endpoint(tenantId)}/${scheduleId}`);
  }

  create(tenantId: string, request: CreateScheduleRequest): Observable<ScheduleDto> {
    return this.http.post<ScheduleDto>(this.endpoint(tenantId), request);
  }

  update(tenantId: string, scheduleId: string, request: CreateScheduleRequest): Observable<ScheduleDto> {
    return this.http.put<ScheduleDto>(`${this.endpoint(tenantId)}/${scheduleId}`, request);
  }

  delete(tenantId: string, scheduleId: string): Observable<void> {
    return this.http.delete<void>(`${this.endpoint(tenantId)}/${scheduleId}`);
  }

  /** `context`: para quien lo pide de fondo y no quiere toasts si falla (la mascota). */
  getAssignments(tenantId: string, context?: HttpContext): Observable<TenantScheduleAssignmentDto[]> {
    return this.http.get<TenantScheduleAssignmentDto[]>(`${this.endpoint(tenantId)}/assignments`, { context });
  }

  createAssignment(tenantId: string, request: CreateScheduleAssignmentRequest): Observable<TenantScheduleAssignmentDto> {
    return this.http.post<TenantScheduleAssignmentDto>(`${this.endpoint(tenantId)}/assignments`, request);
  }

  updateAssignment(tenantId: string, assignmentId: string, request: CreateScheduleAssignmentRequest): Observable<TenantScheduleAssignmentDto> {
    return this.http.put<TenantScheduleAssignmentDto>(`${this.endpoint(tenantId)}/assignments/${assignmentId}`, request);
  }

  deleteAssignment(tenantId: string, assignmentId: string): Observable<void> {
    return this.http.delete<void>(`${this.endpoint(tenantId)}/assignments/${assignmentId}`);
  }
}
