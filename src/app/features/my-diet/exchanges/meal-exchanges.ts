import { Component, inject, input, ChangeDetectionStrategy } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { combineLatest, of, switchMap } from 'rxjs';

import { MealExchangeDto } from '../../../core/api/models/exchange.model';
import { ModalService } from '../../../core/ui';
import { PatientExchangesService } from './patient-exchanges.service';
import { EquivalentsDialog, EquivalentsDialogData } from './equivalents.dialog';
import { formatExchangeAmount } from './exchange-format';

/**
 * Raciones de intercambio de una comida del menú: una pastilla por grupo
 * («2 raciones · Farináceos») que abre sus equivalencias con los gramos de esta
 * comida. Sin intercambios, o con la función apagada por el centro, no pinta
 * nada.
 */
@Component({
  selector: 'app-meal-exchanges',
  standalone: true,
  imports: [TranslocoDirective],
  host: { class: 'contents' },
  template: `
    @if (exchanges().length > 0) {
      <div *transloco="let t" class="mt-2 flex flex-wrap gap-1.5">
        @for (exchange of exchanges(); track exchange.id) {
          <button
            type="button"
            class="ration-chip"
            [attr.aria-label]="t('exchanges.open_equivalents', { label: label(exchange) })"
            (click)="open(exchange)"
          >
            <span class="size-1.5 rounded-pill bg-current opacity-70" aria-hidden="true"></span>
            {{ label(exchange) }}
            <i class="fa-solid fa-chevron-right text-[9px] opacity-60" aria-hidden="true"></i>
          </button>
        }
      </div>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    .ration-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 28px;
      padding: 3px 10px;
      border-radius: var(--r-pill);
      border: 1px solid var(--line);
      background: var(--sunken);
      color: var(--ink);
      font-size: 12px;
      font-weight: 600;
      transition: background-color var(--motion-duration-fast) var(--motion-ease-out);
    }
    .ration-chip:hover { background: color-mix(in srgb, var(--brand-primary) 10%, var(--sunken)); }
    @media (prefers-reduced-motion: reduce) { .ration-chip { transition: none; } }
  `],
})
export class MealExchanges {
  private readonly service = inject(PatientExchangesService);
  private readonly modal = inject(ModalService);
  private readonly transloco = inject(TranslocoService);

  readonly mealId = input.required<string>();

  readonly exchanges = toSignal(
    combineLatest([toObservable(this.mealId), toObservable(this.service.enabled)]).pipe(
      switchMap(([mealId, enabled]) => (enabled ? this.service.mealExchanges(mealId) : of([] as MealExchangeDto[])))
    ),
    { initialValue: [] as MealExchangeDto[] }
  );

  label(exchange: MealExchangeDto): string {
    const rations =
      exchange.targetRations === 1
        ? this.transloco.translate('exchanges.rations_one')
        : this.transloco.translate('exchanges.rations', {
            rations: formatExchangeAmount(exchange.targetRations, this.transloco.getActiveLang()),
          });
    return `${rations} · ${exchange.groupName}`;
  }

  open(exchange: MealExchangeDto): void {
    this.modal
      .open<unknown, EquivalentsDialogData>(EquivalentsDialog, {
        label: this.transloco.translate('exchanges.equivalents_title'),
        size: 'm',
        data: { exchanges: this.exchanges(), initialGroupId: exchange.id },
      })
      .subscribe();
  }
}
