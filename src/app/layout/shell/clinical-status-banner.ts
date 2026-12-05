import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { TenantContextService } from '../../core/tenant/tenant-context.service';

/**
 * Aviso para el paciente cuyo estado clínico cambia lo que puede hacer.
 *
 * En pausa, de alta o en abandono puede consultar su plan y su historial,
 * pero el backend rechaza cualquier registro nuevo; sin este aviso, el
 * paciente solo se enteraba al pulsar «Guardar» y recibir un error. En alta
 * en curso todo funciona, pero el plan puede no estar listo aún.
 *
 * Contrato: `doc/contrato-api/patients/clinical-status.md`.
 */
@Component({
  selector: 'app-clinical-status-banner',
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [':host { display: block; }'],
  template: `
    @if (messageKey(); as key) {
      <div
        *transloco="let t"
        role="status"
        class="mb-5 flex items-start gap-3 rounded-xl border px-4 py-3"
        [class]="readOnly() ? 'border-warn/25 bg-warn-soft text-warn-text' : 'border-accent/20 bg-accent-soft text-accent'"
      >
        <i
          [class]="readOnly() ? 'fa-solid fa-lock' : 'fa-solid fa-hourglass-half'"
          class="mt-0.5 shrink-0 text-[13px]"
          aria-hidden="true"
        ></i>
        <p class="min-w-0 flex-1 text-[13px] font-medium leading-snug">{{ t(key) }}</p>
      </div>
    }
  `,
})
export class ClinicalStatusBanner {
  private readonly tenantCtx = inject(TenantContextService);

  protected readonly readOnly = this.tenantCtx.isReadOnlyPatient;

  protected readonly messageKey = computed(() => {
    switch (this.tenantCtx.clinicalStatus()) {
      case 'ONBOARDING':
        return 'clinical_status_notice.onboarding';
      case 'PAUSED':
        return 'clinical_status_notice.paused';
      case 'DISCHARGED':
        return 'clinical_status_notice.discharged';
      case 'DROPPED_OUT':
        return 'clinical_status_notice.dropped_out';
      default:
        return null;
    }
  });
}
