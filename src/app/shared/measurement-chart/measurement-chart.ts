import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, inject, input, viewChild } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoService } from '@jsverse/transloco';
import { Chart, registerables } from 'chart.js';

import { MeasurementPoint } from '../../core/api/models/body-measurement.model';
import { ThemeService } from '../../core/branding/theme.service';
import { localeFor } from '../utils/date';
import { MeasurementChartKind, buildMeasurementChart } from './measurement-chart-config';

Chart.register(...registerables);

/**
 * Gráfica de evolución de las mediciones de un paciente. La usan la ficha y
 * «Mi evolución»: cada página decide qué puntos y qué vista enseña, y esto se
 * encarga del resto (series, ejes, marcas por origen, idioma, tema y el ciclo
 * de vida de Chart.js).
 */
@Component({
  selector: 'app-measurement-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div class="relative" [style.height.px]="height()"><canvas #canvas></canvas></div>`,
})
export class MeasurementChart {
  readonly points = input.required<readonly MeasurementPoint[]>();
  readonly kind = input.required<MeasurementChartKind>();
  readonly height = input(320);

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly theme = inject(ThemeService);
  private readonly transloco = inject(TranslocoService);
  /** Emite cuando las traducciones del idioma activo están cargadas. */
  private readonly translation = toSignal(this.transloco.selectTranslation());

  private chart: Chart | null = null;
  private frame = 0;

  constructor() {
    afterRenderEffect(() => {
      const canvas = this.canvas().nativeElement;
      const points = this.points();
      const kind = this.kind();
      this.theme.colorScheme();
      this.translation();
      cancelAnimationFrame(this.frame);
      // Un frame después, con las variables CSS del tema nuevo ya aplicadas.
      this.frame = requestAnimationFrame(() => {
        const config = buildMeasurementChart(points, kind, {
          translate: (key) => this.transloco.translate(key),
          locale: localeFor(this.transloco.getActiveLang()),
        });
        this.chart?.destroy();
        this.chart = config ? new Chart(canvas, config) : null;
      });
    });

    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.frame);
      this.chart?.destroy();
      this.chart = null;
    });
  }
}
