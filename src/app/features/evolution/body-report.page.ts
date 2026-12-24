import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { RouterLink } from '@angular/router';
import { map, of, switchMap } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiButtonLoading } from '@taiga-ui/kit';

import { BodyMeasurementService } from '../../core/api/services/body-measurement.api';
import { BodyMeasurementDto, MeasurementSource } from '../../core/api/models/body-measurement.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { AuthService } from '../../core/auth/auth.service';
import { NotificationService } from '../../core/ui';
import { EmptyState } from '../../shared/ui/empty-state';
import { bodyCompositionReportView } from '../../shared/body-composition/body-composition-report';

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
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './body-report.page.html',
})
export default class BodyReportPage implements OnInit {
  private readonly measurementService = inject(BodyMeasurementService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly state = signal<'loading' | 'error' | 'ready'>('loading');
  /** La última toma y la primera página del historial: el informe sale de la más reciente que lo tenga. */
  readonly measurements = signal<BodyMeasurementDto[]>([]);
  readonly downloading = signal(false);

  /** Informe de composición corporal, el mismo que ve el nutricionista en la ficha. */
  readonly view = computed(() => bodyCompositionReportView({ measurements: this.measurements() }));

  /**
   * El PDF se pide para **esa** medición concreta (`/{measurementId}/pdf`), aunque
   * no sea la última (la última puede ser una toma del paciente sin informe).
   */
  readonly pdfAvailable = computed(() => !!this.view()?.measurement?.id);

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.authService.user()?.id;
    if (!tenantId || !userId) return;
    this.state.set('loading');
    // Las tomas que anota el paciente (aun revisadas) no traen informe: si la
    // última es una de ellas, el informe sale de la más reciente que lo tenga.
    this.measurementService
      .getLatest(tenantId, userId)
      .pipe(
        switchMap((latest) =>
          latest?.bodyCompositionReport
            ? of([latest])
            : this.measurementService.list(tenantId, userId, 0, 20).pipe(map((page) => [latest, ...(page?.content ?? [])]))
        )
      )
      .subscribe({
        next: (measurements) => {
          this.measurements.set(measurements.filter((m): m is BodyMeasurementDto => !!m));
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
    const measurement = this.view()?.measurement;
    if (!tenantId || !userId || !measurement?.id) return;
    this.downloading.set(true);
    // PDF de la medición que se está viendo, no del «último» del backend: el
    // informe puede ser de una toma anterior a la última del paciente.
    this.measurementService.downloadMeasurementPdf(tenantId, userId, measurement.id).subscribe({
      next: (blob) => {
        this.downloading.set(false);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `composicion-corporal-${this.pdfFileDate(measurement.measuredAt)}.pdf`;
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

  /** `YYYY-MM-DD` de la toma para el nombre del fichero. */
  private pdfFileDate(measuredAt: string): string {
    const date = new Date(measuredAt);
    return Number.isNaN(date.getTime()) ? 'informe' : date.toISOString().slice(0, 10);
  }
}
