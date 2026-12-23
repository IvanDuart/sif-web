import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiDropdown, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiChip, TuiInputDate } from '@taiga-ui/kit';
import { TuiDay } from '@taiga-ui/cdk';

import {
  DAYS_OF_WEEK,
  DayOfWeek,
  RecurrenceEndType,
  RecurrenceFrequency,
  RecurrenceMonthlyMode,
  RecurrenceRequest,
} from '../../core/api/models/recurrence.model';
import { currentDateLocale } from '../utils/date';
import {
  MAX_APPOINTMENT_OCCURRENCES,
  MAX_RECURRENCE_COUNT,
  MAX_RECURRENCE_INTERVAL,
  MIN_RECURRENCE_COUNT,
  RecurrenceKind,
  WORKDAYS,
  adaptToStart,
  dayOfWeekOf,
  describeMonthlyOption,
  describeRecurrence,
  effectiveWeekDays,
  fromIsoDate,
  monthlyOptions,
  toIsoDate,
  validateRecurrence,
} from './recurrence';

const FREQUENCIES: readonly RecurrenceFrequency[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

/**
 * Editor de la regla de repetición, al estilo de Google Calendar: frecuencia e
 * intervalo, días de la semana (semanal), día o posición (mensual) y fin.
 *
 * Es controlado: el valor vive en el formulario que lo incrusta (`[(value)]`)
 * y las opciones que dependen de la fecha («el primer lunes», «el último
 * viernes») se calculan con `start`, la primera fecha de la serie.
 */
@Component({
  selector: 'app-recurrence-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, TuiChip, TuiDropdown, TuiInput, TuiInputDate, TuiLabel, TuiTextfield],
  template: `
    <div *transloco="let t" class="flex flex-col gap-3">
      <!-- Frecuencia -->
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1 text-xs text-surface-500 dark:text-surface-400">{{ t('recurrence.frequency') }}</legend>
        <div class="flex flex-wrap gap-2">
          @for (frequency of frequencies; track frequency) {
            <button
              tuiChip
              type="button"
              size="m"
              [appearance]="value().frequency === frequency ? 'primary' : 'neutral'"
              [attr.aria-pressed]="value().frequency === frequency"
              (click)="setFrequency(frequency)">
              {{ t('recurrence.frequency_' + frequency.toLowerCase()) }}
            </button>
          }
        </div>
      </fieldset>

      <!-- Intervalo -->
      <div class="flex items-center gap-3">
        <label tuiLabel [for]="idPrefix() + 'Interval'" class="w-28">
          <span>{{ t('recurrence.every') }}</span>
          <tui-textfield>
            <input
              [id]="idPrefix() + 'Interval'"
              tuiInput
              type="number"
              min="1"
              [max]="maxInterval"
              step="1"
              class="tabular-nums"
              [ngModel]="value().interval"
              (ngModelChange)="setInterval($event)" />
          </tui-textfield>
        </label>
        <span class="text-sm text-surface-700 dark:text-surface-200">{{ unitLabel() }}</span>
      </div>

      <!-- Semanal: días -->
      @if (value().frequency === 'WEEKLY') {
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-xs text-surface-500 dark:text-surface-400">{{ t('recurrence.on_days') }}</legend>
          <div class="flex flex-wrap items-center gap-1.5">
            @for (day of days; track day) {
              <button
                tuiChip
                type="button"
                size="s"
                class="min-w-8 justify-center"
                [appearance]="isDaySelected(day) ? 'primary' : 'neutral'"
                [attr.aria-pressed]="isDaySelected(day)"
                [attr.aria-label]="dayLabel(day, 'long')"
                [attr.title]="isStartDay(day) ? t('recurrence.start_day_locked') : dayLabel(day, 'long')"
                [attr.aria-disabled]="isStartDay(day)"
                [class.cursor-default]="isStartDay(day)"
                (click)="toggleDay(day)">
                {{ dayLabel(day, 'narrow') }}
              </button>
            }
            <button
              tuiChip
              type="button"
              size="s"
              class="ml-1"
              [appearance]="isWorkdays() ? 'primary' : 'neutral'"
              [attr.aria-pressed]="isWorkdays()"
              (click)="setWorkdays()">
              {{ t('recurrence.workdays') }}
            </button>
          </div>
        </fieldset>
      }

      <!-- Mensual: día o posición -->
      @if (value().frequency === 'MONTHLY') {
        <fieldset class="flex flex-col gap-2">
          <legend class="mb-1 text-xs text-surface-500 dark:text-surface-400">{{ t('recurrence.monthly_on') }}</legend>
          @if (start()) {
            <div class="flex flex-wrap gap-2">
              @for (option of monthly(); track option.mode) {
                <button
                  tuiChip
                  type="button"
                  size="m"
                  [appearance]="monthlyMode() === option.mode ? 'primary' : 'neutral'"
                  [attr.aria-pressed]="monthlyMode() === option.mode"
                  (click)="setMonthlyMode(option.mode)">
                  {{ option.label }}
                </button>
              }
            </div>
          } @else {
            <p class="text-xs text-surface-400">{{ t('recurrence.pick_start_first') }}</p>
          }
        </fieldset>
      }

      <!-- Fin -->
      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1 text-xs text-surface-500 dark:text-surface-400">{{ t('recurrence.ends') }}</legend>
        <div class="flex flex-wrap gap-2">
          @for (end of endTypes(); track end) {
            <button
              tuiChip
              type="button"
              size="m"
              [appearance]="value().endType === end ? 'primary' : 'neutral'"
              [attr.aria-pressed]="value().endType === end"
              (click)="setEndType(end)">
              {{ t('recurrence.end_' + end.toLowerCase()) }}
            </button>
          }
        </div>

        @if (value().endType === 'UNTIL') {
          <label tuiLabel [for]="idPrefix() + 'Until'" class="w-full sm:max-w-[14rem]">
            <span>{{ t('recurrence.until_label') }}</span>
            <tui-textfield>
              <input
                [id]="idPrefix() + 'Until'"
                tuiInputDate
                [ngModel]="untilDay()"
                (ngModelChange)="setUntil($event)" />
              <tui-calendar *tuiDropdown />
            </tui-textfield>
          </label>
        }

        @if (value().endType === 'COUNT') {
          <div class="flex items-center gap-3">
            <label tuiLabel [for]="idPrefix() + 'Count'" class="w-28">
              <span>{{ t('recurrence.count_label') }}</span>
              <tui-textfield>
                <input
                  [id]="idPrefix() + 'Count'"
                  tuiInput
                  type="number"
                  [min]="minCount"
                  [max]="maxCount()"
                  step="1"
                  class="tabular-nums"
                  [ngModel]="value().count"
                  (ngModelChange)="setCount($event)" />
              </tui-textfield>
            </label>
            <span class="text-sm text-surface-700 dark:text-surface-200">
              {{ kind() === 'appointment' ? t('recurrence.count_unit_appointments') : t('recurrence.count_unit') }}
            </span>
          </div>
        }
      </fieldset>

      @if (errorKey(); as key) {
        <p class="text-xs text-[color:var(--err)]" role="alert">
          {{ t(key, { max: maxCount(), min: minCount }) }}
        </p>
      } @else if (summary()) {
        <p class="text-xs text-surface-500 dark:text-surface-400">
          <i class="fa-solid fa-repeat mr-1.5" aria-hidden="true"></i>{{ summary() }}
        </p>
      }
    </div>
  `,
})
export class RecurrenceEditor {
  private readonly transloco = inject(TranslocoService);
  /** Se relee al cargar o cambiar el idioma para recalcular los textos. */
  private readonly translation = toSignal(this.transloco.selectTranslation());

  /** Citas: sin «Nunca» y como mucho 52. */
  readonly kind = input.required<RecurrenceKind>();
  /** Primera fecha de la serie (fecha y hora locales del formulario). */
  readonly start = input<Date | null>(null);
  /** Prefijo de los `id` de los campos, por si hay dos editores en pantalla. */
  readonly idPrefix = input('recurrence');
  readonly value = model.required<RecurrenceRequest>();

  protected readonly frequencies = FREQUENCIES;
  protected readonly days = DAYS_OF_WEEK;
  protected readonly maxInterval = MAX_RECURRENCE_INTERVAL;
  protected readonly minCount = MIN_RECURRENCE_COUNT;

  readonly maxCount = computed(() =>
    this.kind() === 'appointment' ? MAX_APPOINTMENT_OCCURRENCES : MAX_RECURRENCE_COUNT
  );

  readonly endTypes = computed<RecurrenceEndType[]>(() =>
    this.kind() === 'appointment' ? ['UNTIL', 'COUNT'] : ['NEVER', 'UNTIL', 'COUNT']
  );

  readonly unitLabel = computed(() => {
    this.translation();
    const { frequency, interval } = this.value();
    const plural = interval === 1 ? 'one' : 'many';
    return this.transloco.translate(`recurrence.unit_${frequency.toLowerCase()}_${plural}`);
  });

  readonly monthly = computed(() => {
    this.translation();
    const start = this.start();
    if (!start) return [];
    const locale = currentDateLocale();
    return monthlyOptions(start).map(option => ({
      mode: option.mode,
      label: describeMonthlyOption(option, (k, p) => this.transloco.translate(k, p), locale),
    }));
  });

  readonly monthlyMode = computed<RecurrenceMonthlyMode>(() => this.value().monthlyBy ?? 'DAY_OF_MONTH');

  readonly untilDay = computed(() => {
    const until = this.value().until;
    return until ? TuiDay.fromLocalNativeDate(fromIsoDate(until)) : null;
  });

  readonly isWorkdays = computed(() => {
    const start = this.start();
    const days = start ? effectiveWeekDays(this.value(), start) : (this.value().byDays ?? []);
    return days.length === WORKDAYS.length && WORKDAYS.every(d => days.includes(d));
  });

  readonly errorKey = computed(() => {
    const start = this.start();
    return start ? validateRecurrence(this.value(), start, this.kind()) : null;
  });

  readonly summary = computed(() => {
    this.translation();
    const start = this.start();
    if (!start) return '';
    return describeRecurrence(this.value(), start, (k, p) => this.transloco.translate(k, p), currentDateLocale());
  });

  constructor() {
    // Al cambiar la fecha de inicio, «el último viernes» puede dejar de existir.
    effect(() => {
      const start = this.start();
      if (!start) return;
      untracked(() => {
        const current = this.value();
        const adapted = adaptToStart(current, start);
        if (adapted !== current) this.value.set(adapted);
      });
    });
  }

  private patch(changes: Partial<RecurrenceRequest>): void {
    this.value.update(rule => ({ ...rule, ...changes }));
  }

  setFrequency(frequency: RecurrenceFrequency): void {
    this.patch({ frequency });
  }

  setInterval(value: number | string): void {
    this.patch({ interval: Number(value) });
  }

  dayLabel(day: DayOfWeek, style: 'long' | 'narrow'): string {
    const date = new Date(2024, 0, 1 + DAYS_OF_WEEK.indexOf(day));
    return date.toLocaleDateString(currentDateLocale(), { weekday: style });
  }

  isStartDay(day: DayOfWeek): boolean {
    const start = this.start();
    return !!start && dayOfWeekOf(start) === day;
  }

  isDaySelected(day: DayOfWeek): boolean {
    return this.isStartDay(day) || (this.value().byDays ?? []).includes(day);
  }

  /** El día de la fecha de inicio va siempre (lo incluye el backend), así que no se puede quitar. */
  toggleDay(day: DayOfWeek): void {
    if (this.isStartDay(day)) return;
    const current = new Set(this.value().byDays ?? []);
    if (current.has(day)) current.delete(day);
    else current.add(day);
    this.patch({ byDays: DAYS_OF_WEEK.filter(d => current.has(d)) });
  }

  /** Atajo «laborables»: lunes a viernes, cada semana. */
  setWorkdays(): void {
    this.patch({ byDays: [...WORKDAYS], interval: 1 });
  }

  setMonthlyMode(mode: RecurrenceMonthlyMode): void {
    this.patch({ monthlyBy: mode });
  }

  setEndType(endType: RecurrenceEndType): void {
    const rule = this.value();
    const changes: Partial<RecurrenceRequest> = { endType };
    if (endType === 'COUNT' && !rule.count) changes.count = this.kind() === 'appointment' ? 4 : 8;
    if (endType === 'UNTIL' && !rule.until) {
      // Por defecto, tres meses después del inicio.
      const base = this.start() ?? new Date();
      changes.until = toIsoDate(new Date(base.getFullYear(), base.getMonth() + 3, base.getDate()));
    }
    this.patch(changes);
  }

  setUntil(day: TuiDay | null): void {
    this.patch({ until: day ? toIsoDate(day.toLocalNativeDate()) : null });
  }

  setCount(value: number | string): void {
    this.patch({ count: Number(value) });
  }
}
