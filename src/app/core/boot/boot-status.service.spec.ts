import { TestBed } from '@angular/core/testing';
import { BootStatusService } from './boot-status.service';

describe('BootStatusService', () => {
  let service: BootStatusService;

  beforeEach(() => {
    service = TestBed.inject(BootStatusService);
  });

  it('arranca en pending y sin fallo', () => {
    expect(service.status()).toBe('pending');
    expect(service.failed()).toBeFalse();
  });

  it('marca como fallo los errores de perfil y la falta de centro', () => {
    service.set('profile_error');
    expect(service.failed()).toBeTrue();
    service.set('no_tenant');
    expect(service.failed()).toBeTrue();
    service.set('ready');
    expect(service.failed()).toBeFalse();
  });

  it('retry delega en el manejador registrado y expone el estado de reintento', async () => {
    let release!: () => void;
    const handler = jasmine.createSpy('retry').and.returnValue(new Promise<void>((resolve) => (release = resolve)));
    service.onRetry(handler);

    const pending = service.retry();
    expect(service.retrying()).toBeTrue();

    // Un segundo clic mientras se reintenta no lanza otro arranque.
    await service.retry();
    expect(handler).toHaveBeenCalledTimes(1);

    release();
    await pending;
    expect(service.retrying()).toBeFalse();
  });

  it('retry libera el estado aunque el manejador falle', async () => {
    service.onRetry(() => Promise.reject(new Error('boom')));
    await expectAsync(service.retry()).toBeRejected();
    expect(service.retrying()).toBeFalse();
  });

  it('retry sin manejador no hace nada', async () => {
    await service.retry();
    expect(service.retrying()).toBeFalse();
  });
});
