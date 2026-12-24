import { Component, effect, inject, input, signal, untracked, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiCalendar, TuiDropdown, TuiTextfield } from '@taiga-ui/core';
import { TuiDay } from '@taiga-ui/cdk';
import { TuiBadge, TuiInputDate } from '@taiga-ui/kit';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { DiaryService } from '../../core/api/services/diary.api';
import { AdherenceDto, DiaryEntryDto, DiaryStatus } from '../../core/api/models/diary.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import { normalizeMealType } from '../../core/api/models/meal-enums';

type BadgeAppearance = 'positive' | 'warning' | 'negative' | 'info' | 'neutral';


/**
 * Diario y adherencia (rango de fechas + métricas + registros). Lo usan la
 * ficha del paciente (staff) y «Mi diario» del propio paciente (`selfView`).
 */
@Component({
  selector: 'app-patient-diary-tab',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, TranslocoDirective, TuiBadge, TuiCalendar, TuiDropdown, TuiInputDate, TuiTextfield],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './patient-diary-tab.html',
})
export class PatientDiaryTab {
  private readonly diaryService = inject(DiaryService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  userId = input.required<string>();
  /**
   * El propio paciente mirando su diario: la página ya lleva su título, así
   * que la tarjeta no repite el del staff («…del paciente»), y «Saltada» va en
   * neutro, como en la app (no es un fallo que señalar en rojo).
   */
  selfView = input(false);

  readonly today = new Date();
  /**
   * Rango de los últimos 30 días por defecto. Al cambiar cualquiera de las dos
   * fechas se recarga solo: antes había un botón «Aplicar» manual.
   */
  readonly fromDay = signal<TuiDay | null>(TuiDay.currentLocal().append({ day: -29 }));
  readonly toDay = signal<TuiDay | null>(TuiDay.currentLocal());

  readonly entries = signal<DiaryEntryDto[]>([]);
  readonly adherence = signal<AdherenceDto | null>(null);
  readonly loading = signal(false);

  constructor() {
    effect(() => {
      const userId = this.userId();
      const from = this.fromDay();
      const to = this.toDay();
      // Un rango a medio escribir o invertido no se consulta: el calendario
      // ya impide elegir «hasta» antes de «desde».
      if (!userId || !from || !to || from.dayAfter(to)) return;
      untracked(() => this.load(userId, from.toJSON(), to.toJSON()));
    });
  }

  private load(userId: string, fromDate: string, toDate: string): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.loading.set(true);
    forkJoin({
      entries: this.diaryService
        .list(tenantId, userId, fromDate, toDate)
        .pipe(catchError(() => of([] as DiaryEntryDto[]))),
      adherence: this.diaryService
        .adherence(tenantId, userId, fromDate, toDate)
        .pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ entries, adherence }) => {
        this.entries.set(
          [...entries].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1))
        );
        this.adherence.set(adherence);
        this.loading.set(false);
      },
      error: () => {
        this.entries.set([]);
        this.adherence.set(null);
        this.loading.set(false);
        this.notify.error(this.transloco.translate('diary.load_error'));
      },
    });
  }

  adherencePercent(): number {
    const rate = this.adherence()?.adherenceRate ?? 0;
    return Math.round(rate * 1000) / 10;
  }

  /** El diario llega con el tipo en inglés (`LUNCH`); se pinta traducido como en la dieta. */
  mealTypeLabel(mealType: string | null | undefined): string {
    if (!mealType) return '';
    const key = normalizeMealType(mealType).toLowerCase().replace('ñ', 'n');
    return this.transloco.translate(`diet_detail.meal_types.${key}`, { defaultValue: mealType });
  }

  statusLabelKey(status: DiaryStatus): string {
    return `diary.status_${status.toLowerCase()}`;
  }

  statusAppearance(status: DiaryStatus): BadgeAppearance {
    switch (status) {
      case 'DONE':
        return 'positive';
      case 'PARTIAL':
        return 'warning';
      case 'SWAPPED':
        return 'info';
      default:
        return this.selfView() ? 'neutral' : 'negative';
    }
  }
}
