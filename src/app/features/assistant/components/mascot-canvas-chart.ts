import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Chart, registerables, type ChartConfiguration } from 'chart.js';

import { cssColor, hexToRgba, themePrimary } from '../../../shared/utils/chart-config';
import { describeSeries, displayLabels, formatNumber, type CanvasBlock } from '../copilot/canvas';

Chart.register(...registerables);

/** Los colores de las series después del del centro: la paleta de `--chart-*`. */
const PALETTE: readonly [string, string][] = [
  ['--chart-1', '#2f6fb8'],
  ['--chart-2', '#d0622a'],
  ['--chart-3', '#12957a'],
  ['--chart-4', '#b07d08'],
  ['--chart-5', '#c7537f'],
  ['--chart-7', '#6b54c4'],
];

function colors(count: number): string[] {
  return [themePrimary(), ...PALETTE.map(([token, fallback]) => cssColor(token, fallback))].slice(0, Math.max(count, 1));
}

/**
 * Una gráfica del lienzo (`line`, `bars` o `donut`) con Chart.js, como las de
 * mediciones e ingresos. Es dueña de su `Chart`: lo rehace si cambia el bloque
 * y lo destruye al irse.
 *
 * El `<canvas>` no se lee con un lector de pantalla, así que lleva como
 * etiqueta los puntos en texto.
 */
@Component({
  selector: 'app-mascot-canvas-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<canvas #canvas role="img" [attr.aria-label]="label()"></canvas>`,
  styles: [`
    :host { display: block; position: relative; height: 150px; }
    :host(.donut) { height: 170px; }
  `],
  host: { '[class.donut]': "block().type === 'donut'" },
})
export class MascotCanvasChart {
  readonly block = input.required<CanvasBlock>();
  readonly locale = input('es-ES');

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart: Chart | null = null;

  protected label(): string {
    return describeSeries(this.block(), this.locale());
  }

  constructor() {
    afterRenderEffect(() => {
      const config = this.config(this.block(), this.locale());
      this.chart?.destroy();
      this.chart = new Chart(this.canvas().nativeElement, config);
    });
    inject(DestroyRef).onDestroy(() => this.chart?.destroy());
  }

  private config(block: CanvasBlock, locale: string): ChartConfiguration {
    const labels = displayLabels(block.labels.length > 0 ? block.labels : block.values.map((_, i) => String(i + 1)), locale);
    const unit = block.unit ? ` ${block.unit}` : '';
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tooltip = {
      callbacks: { label: (item: { raw: unknown; dataset: { label?: string } }) =>
        `${item.dataset.label ? `${item.dataset.label}: ` : ''}${formatNumber(item.raw as number | null, locale)}${unit}` },
    };

    if (block.type === 'donut') {
      const palette = colors(block.values.length);
      const fill = block.values.map((_, i) => palette[i % palette.length]);
      return {
        type: 'doughnut',
        data: { labels, datasets: [{ data: block.values, backgroundColor: fill, borderWidth: 0 }] },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: still ? false : undefined,
          cutout: '62%',
          plugins: { legend: { position: 'right', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip },
        },
      } as ChartConfiguration;
    }

    const [first, second] = colors(2);
    const names = [block.title ?? '', ''];
    const line = block.type === 'line';
    const dataset = (data: (number | null)[], color: string, label: string) => ({
      label,
      data,
      borderColor: color,
      backgroundColor: line ? hexToRgba(color, 0.12) : color,
      fill: line,
      tension: 0.3,
      pointRadius: data.length > 30 ? 0 : 3,
      borderWidth: 2,
      borderRadius: line ? 0 : 4,
      spanGaps: false,
    });
    const datasets = [dataset(block.values, first, names[0])];
    if (block.values2) datasets.push(dataset(block.values2, second, names[1]));

    return {
      type: line ? 'line' : 'bar',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: still ? false : undefined,
        plugins: { legend: { display: false }, tooltip },
        scales: {
          x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6, font: { size: 10 } } },
          y: {
            // El peso no empieza en cero: una línea pegada arriba no enseña nada.
            beginAtZero: !line,
            ticks: { maxTicksLimit: 4, font: { size: 10 }, callback: (value) => formatNumber(Number(value), locale) },
          },
        },
      },
    } as ChartConfiguration;
  }
}
