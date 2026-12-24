import { Component, DestroyRef, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiDialogContext } from '@taiga-ui/core';
import { injectContext } from '@taiga-ui/polymorpheus';

import { ExchangeEquivalentDto, MealExchangeDto } from '../../../core/api/models/exchange.model';
import { PatientExchangesService } from './patient-exchanges.service';
import { ExchangeSelection, formatExchangeAmount, gramsForMeal } from './exchange-format';

export interface EquivalentsDialogData {
  /** Grupos con raciones de la comida. Con más de uno se elige primero el grupo. */
  exchanges: MealExchangeDto[];
  /** Grupo con el que se abre (el chip pulsado). */
  initialGroupId?: string;
  /** Desde el diario: tocar un alimento lo elige y cierra. */
  selectable?: boolean;
}

interface EquivalentRow {
  equivalent: ExchangeEquivalentDto;
  grams: number | null;
}

/**
 * Equivalencias de un grupo con los gramos que tocan en esta comida
 * (`raciones × gramos por ración`). En modo elegible (diario) devuelve el
 * alimento tocado como {@link ExchangeSelection}.
 */
@Component({
  selector: 'app-equivalents-dialog',
  standalone: true,
  imports: [NgTemplateOutlet, TranslocoDirective, TuiButton],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div *transloco="let t" class="flex flex-col gap-4">
      @if (data.exchanges.length > 1) {
        <div class="flex flex-wrap gap-1.5" role="group" [attr.aria-label]="t('exchanges.choose_group')">
          @for (exchange of data.exchanges; track exchange.id) {
            <button
              type="button"
              tuiButton
              size="s"
              [appearance]="exchange.id === current()?.id ? 'primary' : 'secondary'"
              [attr.aria-pressed]="exchange.id === current()?.id"
              (click)="pick(exchange)"
            >
              {{ exchange.groupName }}
            </button>
          }
        </div>
      }

      @if (current(); as exchange) {
        <p class="text-[13px] text-surface-500 dark:text-surface-400">
          {{ t('exchanges.grams_hint', { group: exchange.groupName, rations: rationsText(exchange.targetRations) }) }}
        </p>

        @switch (state()) {
          @case ('loading') {
            <p class="py-6 text-center text-sm text-surface-400">{{ t('common.loading') }}</p>
          }
          @case ('error') {
            <div class="flex flex-wrap items-center justify-between gap-3">
              <p class="text-sm text-surface-500">{{ t('exchanges.load_error') }}</p>
              <button type="button" tuiButton appearance="secondary" size="s" (click)="load()">{{ t('common.retry') }}</button>
            </div>
          }
          @case ('ready') {
            @if (rows().length === 0) {
              <p class="text-sm text-surface-500">{{ t('exchanges.no_equivalents') }}</p>
            } @else {
              <ul class="divide-y divide-line overflow-hidden rounded-md border border-line">
                @for (row of rows(); track row.equivalent.id) {
                  <li>
                    @if (data.selectable) {
                      <button
                        type="button"
                        class="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-surface-50 focus-visible:bg-surface-50 disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-surface-700/40"
                        [disabled]="row.grams === null"
                        (click)="choose(exchange, row)"
                      >
                        <ng-container *ngTemplateOutlet="rowBody; context: { $implicit: row }" />
                        <i class="fa-solid fa-chevron-right text-xs text-surface-400" aria-hidden="true"></i>
                      </button>
                    } @else {
                      <div class="flex items-center gap-3 px-4 py-3">
                        <ng-container *ngTemplateOutlet="rowBody; context: { $implicit: row }" />
                      </div>
                    }
                  </li>
                }
              </ul>
              @if (data.selectable) {
                <p class="text-center text-xs text-surface-400">{{ t('exchanges.tap_to_choose') }}</p>
              }
            }
          }
        }
      }

      <ng-template #rowBody let-row>
        <span class="min-w-0 flex-1">
          <span class="block text-sm font-semibold text-surface-900 dark:text-surface-0">{{ row.equivalent.foodName }}</span>
          @if (row.equivalent.householdMeasure) {
            <span class="block text-xs text-surface-500 dark:text-surface-400">{{ row.equivalent.householdMeasure }}</span>
          }
        </span>
        @if (row.grams !== null) {
          <span class="shrink-0 text-sm font-bold tabular-nums text-ink-accent">{{ t('exchanges.grams', { grams: amount(row.grams) }) }}</span>
        }
      </ng-template>
    </div>
  `,
})
export class EquivalentsDialog implements OnInit {
  private readonly exchanges = inject(PatientExchangesService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly context = injectContext<TuiDialogContext<ExchangeSelection | undefined, EquivalentsDialogData>>();

  readonly data = this.context.data;
  readonly current = signal<MealExchangeDto | null>(
    this.data.exchanges.find((exchange) => exchange.id === this.data.initialGroupId) ?? this.data.exchanges[0] ?? null
  );
  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  readonly equivalents = signal<ExchangeEquivalentDto[]>([]);
  readonly rows = computed<EquivalentRow[]>(() => {
    const target = this.current()?.targetRations ?? 0;
    return this.equivalents()
      .map((equivalent) => ({ equivalent, grams: gramsForMeal(target, equivalent.gramsPerRation) }))
      .sort((a, b) => a.equivalent.foodName.localeCompare(b.equivalent.foodName, this.transloco.getActiveLang()));
  });

  ngOnInit(): void {
    this.load();
  }

  pick(exchange: MealExchangeDto): void {
    if (exchange.id === this.current()?.id) return;
    this.current.set(exchange);
    this.load();
  }

  load(): void {
    const exchange = this.current();
    if (!exchange) return;
    this.state.set('loading');
    this.exchanges
      .equivalents(exchange.groupId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((list) => {
        if (exchange.id !== this.current()?.id) return;
        if (list === null) {
          this.state.set('error');
          return;
        }
        this.equivalents.set(list);
        this.state.set('ready');
      });
  }

  choose(exchange: MealExchangeDto, row: EquivalentRow): void {
    if (row.grams === null) return;
    this.context.completeWith({ exchange, equivalent: row.equivalent, grams: row.grams });
  }

  amount(value: number): string {
    return formatExchangeAmount(value, this.transloco.getActiveLang());
  }

  rationsText(rations: number): string {
    return rations === 1
      ? this.transloco.translate('exchanges.rations_one')
      : this.transloco.translate('exchanges.rations', { rations: this.amount(rations) });
  }
}
