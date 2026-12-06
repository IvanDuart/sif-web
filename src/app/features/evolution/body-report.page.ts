import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { map, of, switchMap, tap } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiButtonLoading } from '@taiga-ui/kit';

import { BodyMeasurementService } from '../../core/api/services/body-measurement.api';
import { BodyMeasurementDto, MeasurementSource } from '../../core/api/models/body-measurement.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import { NotificationService } from '../../core/ui';
import { EmptyState } from '../../shared/ui/empty-state';
import {
  RangeBar,
  bodyWaterPct,
  fatBadgeAppearance,
  hasCarriedForwardValues,
  rangeBar,
  segmentRows,
  symmetryPairs,
  asPctOfWeight,
} from './body-report';

interface RangeRow {
  labelKey: string;
  value: number;
  unit: string;
  min: number;
  max: number;
  bar: RangeBar;
}

/**
 * Informe corporal del paciente (`/evolution/report`), como en la app: resumen,
 * rangos de referencia, masa ósea y grasa visceral, análisis por zonas,
 * simetría y PDF.
 *
 * Es el de la medición más reciente que tenga informe; las tomas que anota el
 * paciente no lo traen, así que puede ser de una fecha anterior a la última toma.
 */
@Component({
  selector: 'app-body-report',
  standalone: true,
  imports: [DatePipe, DecimalPipe, RouterLink, TranslocoDirective, TuiBadge, TuiButton, TuiButtonLoading, EmptyState],
  templateUrl: './body-report.page.html',
})
export default class BodyReportPage implements OnInit {
  private readonly measurementService = inject(BodyMeasurementService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  readonly latest = signal<BodyMeasurementDto | null>(null);
  readonly downloading = signal(false);
  /**
   * El PDF del backend sale siempre de `/latest`: si el informe que se ve es de
   * una toma anterior (la última es del paciente y no trae informe), devuelve 404.
   */
  readonly pdfAvailable = signal(false);

  readonly report = computed(() => this.latest()?.bodyCompositionReport ?? null);
  readonly measuredAt = computed(() =>
    this.report() ? (this.latest()?.measuredAt ?? this.report()?.calculatedAt ?? null) : null
  );
  readonly carriedForward = computed(() => {
    const report = this.report();
    return report ? hasCarriedForwardValues(report) : false;
  });

  readonly weight = computed(() => this.report()?.patient?.weightKg ?? this.latest()?.weightKg ?? null);
  readonly fatPct = computed(() => this.latest()?.bodyFatPct ?? null);
  readonly waterPct = computed(() => {
    const report = this.report();
    return report ? bodyWaterPct(report, this.latest()) : null;
  });
  readonly fatBadge = computed(() => fatBadgeAppearance(this.report()?.global?.bodyFatClassification));

  readonly ranges = computed<RangeRow[]>(() => {
    const report = this.report();
    const ranges = report?.referenceRanges;
    if (!report || !ranges) return [];
    const weight = this.weight();
    const candidates: Omit<RangeRow, 'bar'>[] = [];
    const push = (labelKey: string, value: number | null | undefined, unit: string, min: number | null, max: number | null) => {
      if (value == null || min == null || max == null) return;
      candidates.push({ labelKey, value, unit, min, max });
    };
    push('body_report.weight', weight, 'kg', ranges.normalWeightMinKg, ranges.normalWeightMaxKg);
    push('body_report.body_fat', this.fatPct(), '%', ranges.fatMassPctMin, ranges.fatMassPctMax);
    // El agua se enseña en %, como la da la báscula; la banda del backend (kg) se
    // pasa a % con el mismo peso con el que él la calculó.
    push(
      'body_report.water',
      this.waterPct(),
      '%',
      asPctOfWeight(ranges.waterMassMinKg, weight),
      asPctOfWeight(ranges.waterMassMaxKg, weight)
    );
    push('body_report.bone_mass', report.global?.boneComposition?.boneMassKg, 'kg', ranges.boneMassMinKg, ranges.boneMassMaxKg);
    return candidates.flatMap((row) => {
      const bar = rangeBar(row.value, row.min, row.max);
      return bar ? [{ ...row, bar }] : [];
    });
  });

  readonly segments = computed(() => {
    const report = this.report();
    return report ? segmentRows(report) : [];
  });

  readonly pairs = computed(() => {
    const report = this.report();
    return (report ? symmetryPairs(report) : []).map((pair) => ({
      ...pair,
      showFat: pair.rightFatPct != null && pair.leftFatPct != null,
      // Que la masa magra no sea comparable no silencia la alerta de grasa: son dos ejes.
      showLean: pair.leanMassComparable && pair.rightLeanMassKg != null && pair.leftLeanMassKg != null,
    }));
  });

  // Valores normalizados a `null` (el contrato los manda opcionales u omitidos).
  readonly bmi = computed(() => this.report()?.global?.bmi ?? null);
  readonly fatMassKg = computed(() => this.report()?.global?.fatMassKg ?? null);
  readonly boneMassKg = computed(() => this.report()?.global?.boneComposition?.boneMassKg ?? null);
  readonly visceralFat = computed(() => this.report()?.global?.visceralFatLevel ?? null);
  readonly frameDescription = computed(() => this.report()?.bodyFrame?.localizedDescription ?? null);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;
    this.state.set('loading');
    this.pdfAvailable.set(false);
    // Las tomas que anota el paciente (aun revisadas) no traen informe: si la
    // última es una de ellas, se enseña el de la toma más reciente que lo tenga,
    // igual que en la ficha del staff.
    this.measurementService
      .getLatest(tenantId, userId)
      .pipe(
        switchMap((latest) =>
          latest?.bodyCompositionReport
            ? of(latest).pipe(tap(() => this.pdfAvailable.set(true)))
            : this.measurementService
                .list(tenantId, userId, 0, 20)
                .pipe(map((page) => page?.content?.find((m) => !!m.bodyCompositionReport) ?? latest))
        )
      )
      .subscribe({
        next: (measurement) => {
          this.latest.set(measurement);
          this.state.set('ready');
        },
        error: () => this.state.set('error'),
      });
  }

  /** Nota de procedencia de un valor heredado de otra toma (o del perfil). */
  sourceNote(source: MeasurementSource | null | undefined, carriedFrom: string | null | undefined): { key: string; date: string | null } | null {
    if (source !== 'CARRIED_FORWARD') return null;
    return carriedFrom ? { key: 'body_report.source_carried', date: carriedFrom } : { key: 'body_report.source_carried_profile', date: null };
  }

  downloadPdf(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;
    this.downloading.set(true);
    this.measurementService.downloadCompositionPdf(tenantId, userId).subscribe({
      next: (blob) => {
        this.downloading.set(false);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'composicion-corporal.pdf';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      },
      error: (error: HttpErrorResponse) => {
        this.downloading.set(false);
        // El resto de errores ya los avisa el interceptor; el 404 llega silenciado.
        if (error.status === 404) this.notify.warning(this.transloco.translate('body_report.pdf_unavailable'));
      },
    });
  }
}
