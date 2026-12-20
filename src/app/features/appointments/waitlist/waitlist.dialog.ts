import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiSegmented } from '@taiga-ui/kit';

import { WaitlistService } from '../../../core/api/services/waitlist.api';
import {
  WaitlistEntryDto,
  WaitlistOfferDto,
  WaitlistOfferStatus,
  WaitlistRecipientStatus,
} from '../../../core/api/models/waitlist.model';
import { resolveWaitlistError } from '../../../core/api/waitlist-errors';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { ConfirmService, ModalService, NotificationService } from '../../../core/ui';
import { currentDateLocale } from '../../../shared/utils/date';
import { summarizeEntry } from '../../../shared/waitlist/waitlist-format';
import { WaitlistEntryDialog, WaitlistEntryDialogData } from '../../../shared/waitlist/waitlist-entry.dialog';
import { WaitlistOfferDialog, WaitlistOfferDialogData } from './waitlist-offer.dialog';

type BadgeAppearance = 'success' | 'warning' | 'error' | 'neutral' | 'info';

/**
 * Lista de espera del centro (P10, staff): quién espera y con qué preferencias,
 * y las ofertas de huecos recientes con la respuesta de cada paciente.
 */
@Component({
  selector: 'app-waitlist-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, TuiButton, TuiBadge, TuiSegmented],
  template: `
    <div *transloco="let t" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <tui-segmented [activeItemIndex]="tab()" (activeItemIndexChange)="tab.set($event)">
          <button type="button">{{ t('waitlist.tab_entries', { n: entries().length }) }}</button>
          <button type="button">{{ t('waitlist.tab_offers', { n: offers().length }) }}</button>
        </tui-segmented>
        <div class="flex flex-wrap gap-2">
          <button tuiButton type="button" appearance="secondary" size="s" (click)="addEntry()">
            <i class="fa-solid fa-user-plus mr-1.5" aria-hidden="true"></i>{{ t('waitlist.add_patient') }}
          </button>
          <button tuiButton type="button" appearance="primary" size="s" (click)="offerSlot()">
            <i class="fa-solid fa-paper-plane mr-1.5" aria-hidden="true"></i>{{ t('waitlist.offer_slot') }}
          </button>
        </div>
      </div>

      @if (loading()) {
        <p class="py-6 text-center text-sm text-surface-400">{{ t('common.loading') }}</p>
      } @else if (error()) {
        <p class="text-sm text-[color:var(--err)]" role="alert">{{ error() }}</p>
      } @else if (tab() === 0) {
        @if (entries().length === 0) {
          <p class="py-6 text-center text-sm text-surface-500">{{ t('waitlist.empty_entries') }}</p>
        } @else {
          <ul class="max-h-[60vh] divide-y divide-line overflow-y-auto rounded-sm border border-line">
            @for (entry of entries(); track entry.id) {
              <li class="flex flex-wrap items-start gap-3 px-3 py-3">
                <div class="min-w-0 flex-1">
                  <p class="text-sm font-semibold">{{ entry.patientName }}</p>
                  <p class="text-xs text-surface-500">{{ summary(entry) }}</p>
                  <p class="text-xs text-surface-400">
                    {{ entry.nutritionistName || t('waitlist.any_nutritionist') }}
                    @if (entry.appointmentStartTime) {
                      · {{ t('waitlist.wants_to_advance', { date: formatDate(entry.appointmentStartTime) }) }}
                    }
                    · {{ t('waitlist.since', { date: formatDay(entry.createdAt) }) }}
                  </p>
                  @if (entry.notes) {
                    <p class="mt-1 whitespace-pre-line text-xs text-surface-600 dark:text-surface-300">{{ entry.notes }}</p>
                  }
                </div>
                <div class="flex gap-1">
                  <button tuiButton type="button" appearance="flat" size="xs" (click)="editEntry(entry)">{{ t('common.edit') }}</button>
                  <button tuiButton type="button" appearance="flat-destructive" size="xs" (click)="removeEntry(entry)">
                    {{ t('waitlist.remove') }}
                  </button>
                </div>
              </li>
            }
          </ul>
        }
      } @else {
        @if (offers().length === 0) {
          <p class="py-6 text-center text-sm text-surface-500">{{ t('waitlist.empty_offers') }}</p>
        } @else {
          <ul class="max-h-[60vh] divide-y divide-line overflow-y-auto rounded-sm border border-line">
            @for (offer of offers(); track offer.id) {
              <li class="flex flex-col gap-2 px-3 py-3">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="text-sm font-semibold tabular-nums">{{ formatSlot(offer) }}</span>
                  <span tuiBadge size="s" [appearance]="offerAppearance(offer.status)">
                    {{ t('waitlist.offer_status_' + offer.status.toLowerCase()) }}
                  </span>
                  <span class="text-xs text-surface-500">{{ offer.nutritionistName }}</span>
                  @if (offer.status === 'OPEN') {
                    <button tuiButton type="button" appearance="flat-destructive" size="xs" class="ml-auto" (click)="withdraw(offer)">
                      {{ t('waitlist.withdraw') }}
                    </button>
                  }
                </div>
                <div class="flex flex-wrap gap-1.5">
                  @for (r of offer.recipients; track r.entryId) {
                    <span tuiBadge size="s" [appearance]="recipientAppearance(r.status)">
                      {{ r.patientName }} · {{ t('waitlist.recipient_' + r.status.toLowerCase()) }}
                    </span>
                  }
                </div>
              </li>
            }
          </ul>
        }
      }
    </div>
  `,
})
export class WaitlistDialog implements OnInit {
  private readonly waitlist = inject(WaitlistService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly modal = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly tab = signal(0);
  readonly entries = signal<WaitlistEntryDto[]>([]);
  readonly offers = signal<WaitlistOfferDto[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.error.set('');
    this.waitlist.list(tenantId).subscribe({
      next: list => {
        this.entries.set(list);
        this.loading.set(false);
      },
      error: err => {
        this.loading.set(false);
        this.error.set(resolveWaitlistError(err, 'waitlist.load_error', key => this.transloco.translate(key)));
      },
    });
    this.waitlist.offers(tenantId).subscribe({
      // Las más recientes primero: es lo que se viene a mirar.
      next: list => this.offers.set([...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))),
      error: () => this.offers.set([]),
    });
  }

  addEntry(): void {
    this.openEntry(null);
  }

  editEntry(entry: WaitlistEntryDto): void {
    this.openEntry(entry);
  }

  removeEntry(entry: WaitlistEntryDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.confirm
      .confirm({
        label: this.transloco.translate('waitlist.remove'),
        content: this.transloco.translate('waitlist.remove_confirm', { name: entry.patientName }),
        yes: this.transloco.translate('waitlist.remove'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe(confirmed => {
        if (!confirmed) return;
        this.waitlist.remove(tenantId, entry.id).subscribe({
          next: () => {
            this.notify.success(this.transloco.translate('waitlist.removed'));
            this.load();
          },
          error: err =>
            this.notify.error(resolveWaitlistError(err, 'waitlist.save_error', key => this.transloco.translate(key))),
        });
      });
  }

  offerSlot(): void {
    this.modal
      .open<WaitlistOfferDto | undefined, WaitlistOfferDialogData>(WaitlistOfferDialog, {
        label: this.transloco.translate('waitlist.offer_title'),
        size: 'm',
        data: {},
      })
      .subscribe(offer => {
        if (offer) {
          this.load();
          this.tab.set(1);
        }
      });
  }

  withdraw(offer: WaitlistOfferDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.confirm
      .confirm({
        label: this.transloco.translate('waitlist.withdraw'),
        content: this.transloco.translate('waitlist.withdraw_confirm'),
        yes: this.transloco.translate('waitlist.withdraw'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe(confirmed => {
        if (!confirmed) return;
        this.waitlist.withdraw(tenantId, offer.id).subscribe({
          next: () => this.load(),
          error: err =>
            this.notify.error(resolveWaitlistError(err, 'waitlist.offer_error', key => this.transloco.translate(key))),
        });
      });
  }

  summary(entry: WaitlistEntryDto): string {
    return summarizeEntry(entry, (key, params) => this.transloco.translate(key, params), currentDateLocale());
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleString(currentDateLocale(), {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }

  formatDay(iso: string): string {
    return new Date(iso).toLocaleDateString(currentDateLocale(), { day: 'numeric', month: 'short' });
  }

  formatSlot(offer: WaitlistOfferDto): string {
    const start = new Date(offer.startTime);
    const end = new Date(offer.endTime);
    const day = start.toLocaleDateString(currentDateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
    const hour = (d: Date) => d.toLocaleTimeString(currentDateLocale(), { hour: '2-digit', minute: '2-digit' });
    return `${day}, ${hour(start)}–${hour(end)}`;
  }

  offerAppearance(status: WaitlistOfferStatus): BadgeAppearance {
    switch (status) {
      case 'OPEN': return 'info';
      case 'TAKEN': return 'success';
      default: return 'neutral';
    }
  }

  recipientAppearance(status: WaitlistRecipientStatus): BadgeAppearance {
    switch (status) {
      case 'ACCEPTED': return 'success';
      case 'DECLINED': return 'error';
      case 'PENDING': return 'warning';
      default: return 'neutral';
    }
  }

  private openEntry(entry: WaitlistEntryDto | null): void {
    this.modal
      .open<WaitlistEntryDto | undefined, WaitlistEntryDialogData>(WaitlistEntryDialog, {
        label: this.transloco.translate(entry ? 'waitlist.edit_title' : 'waitlist.add_title'),
        size: 'm',
        data: { entry, staff: true },
      })
      .subscribe(saved => {
        if (saved) this.load();
      });
  }
}
