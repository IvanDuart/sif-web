import { TestBed } from '@angular/core/testing';
import { TranslocoService } from '@jsverse/transloco';
import { Subject, throwError } from 'rxjs';
import { AppointmentDto } from '../../core/api/models/appointment.model';
import { AppointmentService } from '../../core/api/services/appointment.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import { AppointmentStatusChangeService } from './appointment-status-change';

describe('AppointmentStatusChangeService', () => {
  let tenantId: string | null;
  let api: jasmine.SpyObj<AppointmentService>;
  let notify: jasmine.SpyObj<NotificationService>;
  let service: AppointmentStatusChangeService;

  beforeEach(() => {
    tenantId = 't1';
    api = jasmine.createSpyObj<AppointmentService>('AppointmentService', ['updateStatus']);
    notify = jasmine.createSpyObj<NotificationService>('NotificationService', ['success', 'error']);
    TestBed.configureTestingModule({
      providers: [
        { provide: AppointmentService, useValue: api },
        { provide: NotificationService, useValue: notify },
        { provide: TenantContextService, useValue: { currentTenantId: () => tenantId } },
        { provide: TranslocoService, useValue: { translate: (key: string) => key } },
      ],
    });
    service = TestBed.inject(AppointmentStatusChangeService);
  });

  it('marks the appointment as updating until the backend answers, then toasts success', () => {
    const response = new Subject<AppointmentDto>();
    api.updateStatus.and.returnValue(response);
    const results: boolean[] = [];

    service.changeStatus({ id: 'a1' }, 'COMPLETED').subscribe((ok) => results.push(ok));

    expect(api.updateStatus).toHaveBeenCalledWith('t1', 'a1', { status: 'COMPLETED' });
    expect(service.isUpdating('a1')).toBeTrue();
    expect(service.isUpdating('a2')).toBeFalse();

    response.next({} as AppointmentDto);
    response.complete();

    expect(results).toEqual([true]);
    expect(service.isUpdating('a1')).toBeFalse();
    expect(notify.success).toHaveBeenCalledTimes(1);
  });

  it('emits false without toasting when the backend fails (the interceptor already did)', () => {
    api.updateStatus.and.returnValue(throwError(() => new Error('boom')));
    const results: boolean[] = [];

    service.changeStatus({ id: 'a1' }, 'NO_SHOW').subscribe((ok) => results.push(ok));

    expect(results).toEqual([false]);
    expect(service.isUpdating('a1')).toBeFalse();
    expect(notify.success).not.toHaveBeenCalled();
    expect(notify.error).not.toHaveBeenCalled();
  });

  it('does nothing without a tenant', () => {
    tenantId = null;
    const results: boolean[] = [];

    service.changeStatus({ id: 'a1' }, 'CANCELLED').subscribe((ok) => results.push(ok));

    expect(results).toEqual([false]);
    expect(api.updateStatus).not.toHaveBeenCalled();
  });

  it('does not call the backend until subscribed', () => {
    service.changeStatus({ id: 'a1' }, 'CANCELLED');
    expect(api.updateStatus).not.toHaveBeenCalled();
  });
});
