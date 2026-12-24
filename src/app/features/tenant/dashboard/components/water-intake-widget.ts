import { Component, Input, OnInit, inject, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { catchError, forkJoin, of } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { WaterIntakeService } from '../../../../core/api/services/water-intake.api';
import { TenantContextService } from '../../../../core/tenant/tenant-context.service';
import { AuthService } from '../../../../core/auth/auth.service';
import { WaterIntakeDto } from '../../../../core/api/models/water-intake.model';
import { NotificationService } from '../../../../core/ui';
import { TuiButton, TuiInput, TuiTextfield } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';
import { currentDateLocale } from '../../../../shared/utils/date';

@Component({
  selector: 'app-water-intake-widget',
  standalone: true,
  imports: [CommonModule, FormsModule, TranslocoDirective, TuiButton, TuiInput, TuiTextfield, TuiBadge],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './water-intake-widget.html'
})
export class WaterIntakeWidget implements OnInit {
  @Input() patientId!: string;

  private readonly waterService = inject(WaterIntakeService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly circumference = 2 * Math.PI * 64; // r=64 -> 402.12

  /** Escala de las barras del historial: 3 L equivalen al 100 %. */
  private static readonly BAR_MAX_ML = 3000;
  /** Fallback si todavía no hay ningún registro con objetivo resuelto. */
  private static readonly DEFAULT_GOAL_ML = 2000;

  /** Posición de la marca del objetivo sobre la barra (por registro). */
  goalPercentFor(item: WaterIntakeDto): number {
    const goal = this.resolvedGoal(item);
    return Math.max(0, Math.min(100, (goal / WaterIntakeWidget.BAR_MAX_ML) * 100));
  }

  barPercent(amountMl: number): number {
    return Math.max(0, Math.min(100, (amountMl / WaterIntakeWidget.BAR_MAX_ML) * 100));
  }

  loading = signal(false);
  history = signal<WaterIntakeDto[]>([]);
  todayAmount = signal(0);
  /** Objetivo del día ya resuelto por el backend (perfil → centro → 2000). */
  todayGoalMl = signal(WaterIntakeWidget.DEFAULT_GOAL_ML);
  isGoalReached = computed(() => this.todayAmount() >= this.todayGoalMl());
  remainingAmount = computed(() => Math.max(0, this.todayGoalMl() - this.todayAmount()));

  customAmount: number | null = null;

  /** Solo el propio paciente registra su agua, y no en pausa ni de alta. */
  canManage = computed(() => {
    return this.authService.user()?.id === this.patientId && !this.tenantCtx.isReadOnlyPatient();
  });

  get strokeDashoffset(): number {
    const percent = Math.min(100, (this.todayAmount() / this.todayGoalMl()) * 100);
    return this.circumference - (percent / 100) * this.circumference;
  }

  ngOnInit() {
    this.loadData();
  }

  loadData() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.patientId) return;

    this.loading.set(true);
    const today = new Date();
    const start = new Date();
    start.setDate(today.getDate() - 6);

    const format = (d: Date) => d.toISOString().split('T')[0];

    forkJoin({
      history: this.waterService.getHistory(tenantId, this.patientId, format(start), format(today)),
      // Un fallo aquí no debe tumbar el widget: se cae a lo que traigan los registros.
      goal: this.waterService.getGoal(tenantId, this.patientId).pipe(catchError(() => of(null))),
    }).subscribe({
      next: ({ history: res, goal }) => {
        const sorted = (res || []).sort((a, b) => b.recordDate.localeCompare(a.recordDate));
        this.history.set(sorted);

        const todayStr = format(new Date());
        const todayRecord = sorted.find(r => r.recordDate === todayStr);
        this.todayAmount.set(todayRecord?.amountMl || 0);

        // El objetivo lo resuelve el backend (perfil → centro → 2000) en su propio endpoint,
        // que responde aunque no haya registros. Antes solo viajaba dentro de cada registro y,
        // con la lista vacía, el widget enseñaba 2000 aunque el perfil dijera otra cosa.
        const latestWithGoal = sorted.find(r => r.goalMl != null);
        this.todayGoalMl.set(
          goal?.goalMl ?? todayRecord?.goalMl ?? latestWithGoal?.goalMl ?? WaterIntakeWidget.DEFAULT_GOAL_ML
        );

        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  addWater(amount: number) {
    this.updateTodayWater(this.todayAmount() + amount);
  }

  logCustomWater() {
    if (this.customAmount == null || this.customAmount <= 0) return;
    this.addWater(this.customAmount);
    this.customAmount = null;
  }

  private updateTodayWater(newAmount: number) {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    const todayStr = new Date().toISOString().split('T')[0];

    this.waterService.update(tenantId, userId, todayStr, { amountMl: newAmount }).subscribe({
      next: () => {
        this.loadData();
      },
      error: () => {
        this.notify.error(this.transloco.translate('water_intake.log_error'));
      }
    });
  }

  deleteRecord(record: WaterIntakeDto) {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;

    this.waterService.delete(tenantId, userId, record.id).subscribe({
      next: () => {
        this.loadData();
      },
      error: () => {
        this.notify.error(this.transloco.translate('water_intake.delete_error'));
      }
    });
  }

  /** Objetivo resuelto de un registro; si el backend no lo manda, el del día. */
  private resolvedGoal(item: WaterIntakeDto): number {
    return item.goalMl ?? this.todayGoalMl();
  }

  formatDate(dateStr: string): string {
    const d = new Date(dateStr + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    if (d.getTime() === today.getTime()) {
      return this.transloco.translate('water_intake.today');
    } else if (d.getTime() === yesterday.getTime()) {
      return this.transloco.translate('water_intake.yesterday');
    }

    return d.toLocaleDateString(currentDateLocale(), { weekday: 'long', day: 'numeric' });
  }
}
