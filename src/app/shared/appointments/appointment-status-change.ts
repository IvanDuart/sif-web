import { Injectable, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, catchError, defer, finalize, map, of } from 'rxjs';
import { UpdateAppointmentStatusRequest } from '../../core/api/models/appointment.model';
import { AppointmentService } from '../../core/api/services/appointment.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';

export type AppointmentStatusChange = UpdateAppointmentStatusRequest['status'];

/**
 * Cambia el estado de una cita (atendida, no presentada, cancelada) desde la
 * agenda, el panel o el diálogo de la cita.
 *
 * - Emite `true` si el backend lo aceptó y `false` si no, o si no hay tenant.
 *   No lanza error: el aviso del fallo ya lo da `errorInterceptor`.
 * - Solo avisa del éxito. Recargar listas o cerrar el diálogo es de quien llama.
 * - `isUpdating(id)` dice si esa cita tiene un cambio en curso.
 */
@Injectable({ providedIn: 'root' })
export class AppointmentStatusChangeService {
  private readonly api = inject(AppointmentService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  private readonly updating = signal<ReadonlySet<string>>(new Set());

  isUpdating(appointmentId: string): boolean {
    return this.updating().has(appointmentId);
  }

  changeStatus(appointment: { id: string }, status: AppointmentStatusChange): Observable<boolean> {
    return defer(() => {
      const tenantId = this.tenantCtx.currentTenantId();
      if (!tenantId) return of(false);

      this.mark(appointment.id, true);
      return this.api.updateStatus(tenantId, appointment.id, { status }).pipe(
        map(() => {
          this.notify.success(
            this.transloco.translate('appointments.update_success'),
            this.transloco.translate('common.success')
          );
          return true;
        }),
        catchError(() => of(false)),
        finalize(() => this.mark(appointment.id, false))
      );
    });
  }

  private mark(appointmentId: string, busy: boolean): void {
    this.updating.update((current) => {
      const next = new Set(current);
      if (busy) next.add(appointmentId);
      else next.delete(appointmentId);
      return next;
    });
  }
}
