import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { TuiTable } from '@taiga-ui/addon-table';
import { toSignal } from '@angular/core/rxjs-interop';

import { formatNumber, type CanvasBlockSize, type NutiCanvas } from '../copilot/canvas';
import { MascotCanvasChart } from './mascot-canvas-chart';

const WIDTH: Record<CanvasBlockSize, number> = { small: 2, wide: 4, full: 6 };

export function canvasSpans(sizes: readonly CanvasBlockSize[]): number[] {
  const spans = sizes.map((size) => WIDTH[size]);
  let used = 0;
  spans.forEach((span, index) => {
    used += span;
    const next = spans[index + 1];
    if (next === undefined || used + next > 6) {
      spans[index] += 6 - used;
      used = 0;
    }
  });
  return spans;
}

/**
 * Lo que Nuti dibuja en el chat (`draw_canvas`): una rejilla de bloques en
 * orden de lectura. `small` ocupa un tercio, `wide` dos y `full` todo; en un
 * móvil, todos el ancho entero.
 *
 * Cada bloque dice de dónde salen sus números: la fuente que puso el modelo,
 * «Calculado por Nuti» si los escribió él, o «Sin datos» si la referencia no
 * se resolvió. Un bloque vacío nunca se pinta como si dijera algo.
 */
@Component({
  selector: 'app-mascot-canvas',
  standalone: true,
  imports: [TuiTable, TranslocoPipe, MascotCanvasChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <figure class="canvas" [attr.aria-label]="canvas().title || ('assistant.canvas_label' | transloco)">
      @if (canvas().title; as title) {
        <figcaption class="canvas__title">{{ title }}</figcaption>
      }
      <div class="canvas__grid">
        @for (block of canvas().blocks; track $index) {
          <section [class]="'block block--' + block.size" [style.--span]="spans()[$index]" [attr.data-canvas-block]="block.type">
            @if (block.title && block.type !== 'kpi') {
              <h4 class="block__title">{{ block.title }}</h4>
            }
            @if (block.unavailable) {
              <p class="block__empty">
                <i class="fa-regular fa-circle-question" aria-hidden="true"></i>
                {{ 'assistant.canvas_unavailable' | transloco }}
              </p>
            } @else {
              @switch (block.type) {
                @case ('kpi') {
                  <p class="kpi__label">{{ block.title }}</p>
                  <p class="kpi__value">
                    {{ number(block.values[block.values.length - 1] ?? null) }}
                    @if (block.unit) {
                      <span class="kpi__unit">{{ block.unit }}</span>
                    }
                  </p>
                }
                @case ('note') {
                  <p class="block__note">{{ block.text }}</p>
                }
                @case ('table') {
                  <div class="block__scroll">
                    <table tuiTable size="s" class="w-full" [attr.aria-label]="block.title || null">
                      @if (block.columns.length > 0) {
                        <thead>
                          <tr>
                            @for (column of block.columns; track $index) {
                              <th tuiTh scope="col">{{ column }}</th>
                            }
                          </tr>
                        </thead>
                      }
                      <tbody tuiTbody>
                        @for (row of block.rows; track $index) {
                          <tr tuiTr>
                            @for (cell of row; track $index) {
                              <td tuiTd>{{ cell }}</td>
                            }
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
                @default {
                  <app-mascot-canvas-chart [block]="block" [locale]="locale()" />
                }
              }
            }
            @if (!block.unavailable && (block.source || block.computed)) {
              <p class="block__foot">
                @if (block.computed) {
                  <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>
                  {{ 'assistant.canvas_computed' | transloco }}
                } @else {
                  {{ block.source }}
                }
              </p>
            }
          </section>
        }
      </div>
    </figure>
  `,
  styles: [`
    :host { display: block; }
    .canvas { margin: 0.5rem 0 0; }
    .canvas__title { font-weight: 600; font-size: 0.875rem; margin-bottom: 0.5rem; }
    .canvas__grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0.5rem; }
    .block {
      grid-column: span 6;
      min-width: 0;
      padding: 0.625rem 0.75rem;
      border: 1px solid var(--tui-border-normal, rgb(0 0 0 / 10%));
      border-radius: 12px;
      background: var(--tui-background-base, #fff);
    }
    .block { grid-column: span var(--span, 6); }
    .block__title, .kpi__label { font-size: 0.75rem; font-weight: 500; color: var(--tui-text-secondary); margin: 0 0 0.375rem; }
    .kpi__value { font-size: 1.5rem; font-weight: 600; line-height: 1.1; margin: 0; font-variant-numeric: tabular-nums; }
    .kpi__unit { font-size: 0.875rem; font-weight: 500; color: var(--tui-text-secondary); }
    .block__note { margin: 0; font-size: 0.8125rem; line-height: 1.45; }
    .block__empty { margin: 0; font-size: 0.8125rem; color: var(--tui-text-secondary); }
    .block__foot { margin: 0.375rem 0 0; font-size: 0.71875rem; color: var(--tui-text-tertiary, var(--tui-text-secondary)); }
    .block__foot i { margin-inline-end: 0.25rem; }
    .block__scroll { max-height: 220px; overflow: auto; }
    @media (width <= 640px) {
      .block { grid-column: span 6; }
    }
  `],
})
export class MascotCanvas {
  private readonly transloco = inject(TranslocoService);
  private readonly lang = toSignal(this.transloco.langChanges$, { initialValue: this.transloco.getActiveLang() });

  readonly canvas = input.required<NutiCanvas>();

  protected readonly locale = computed(() => (this.lang()?.startsWith('en') ? 'en-GB' : 'es-ES'));

  /**
   * Cuántas de las 6 columnas ocupa cada bloque: `small` 2, `wide` 4, `full`
   * 6, y el último de cada fila se estira hasta el borde para no dejar un hueco.
   */
  protected readonly spans = computed(() => canvasSpans(this.canvas().blocks.map((block) => block.size)));

  protected number(value: number | null): string {
    return formatNumber(value, this.locale());
  }
}
