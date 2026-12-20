import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

import { AppointmentDto } from '../../../core/api/models/appointment.model';
import { WaitlistService } from '../../../core/api/services/waitlist.api';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { ConfirmService, ModalService } from '../../../core/ui';
import { WaitlistOfferDialog, WaitlistOfferDialogData } from './waitlist-offer.dialog';
import { WaitlistOfferDto } from '../../../core/api/models/waitlist.model';

/**
 * Tras cancelar una cita, sugiere ofrecer el hueco a la lista de espera (P10).
 *
 * Vive fuera del diálogo de la cita porque ese diálogo se cierra al cancelar:
 * la sugerencia llega después, y solo si hay candidatos que encajan. Si no los
 * hay (o el hueco ya pasó), no se muestra nada.
 */
@Injectable({ providedIn: 'root' })
export class WaitlistSuggestService {
  private readonly waitlist = inject(WaitlistService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly confirm = inject(ConfirmService);
  private readonly modal = inject(ModalService);
  private readonly transloco = inject(TranslocoService);

  suggestAfterCancel(appointment: AppointmentDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !appointment.nutritionistId) return;
    if (new Date(appointment.startTime).getTime() <= Date.now()) return;

    this.waitlist
      .candidates(tenantId, appointment.nutritionistId, appointment.startTime, appointment.endTime)
      .subscribe({
        next: candidates => {
          if (candidates.length === 0) return;
          this.confirm
            .confirm({
              label: this.transloco.translate('waitlist.suggest_title'),
              content: this.transloco.translate('waitlist.suggest_content', { n: candidates.length }),
              yes: this.transloco.translate('waitlist.suggest_yes'),
              no: this.transloco.translate('waitlist.suggest_no'),
            })
            .subscribe(confirmed => {
              if (!confirmed) return;
              this.modal
                .open<WaitlistOfferDto | undefined, WaitlistOfferDialogData>(WaitlistOfferDialog, {
                  label: this.transloco.translate('waitlist.offer_title'),
                  size: 'm',
                  data: {
                    nutritionistId: appointment.nutritionistId,
                    startTime: appointment.startTime,
                    endTime: appointment.endTime,
                    typeId: appointment.typeId,
                    sourceAppointmentId: appointment.id,
                    candidates,
                  },
                })
                .subscribe();
            });
        },
        // La sugerencia es un extra: si falla, la cancelación ya está hecha.
        error: () => undefined,
      });
  }
}
