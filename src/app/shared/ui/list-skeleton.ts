import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TuiSkeleton } from '@taiga-ui/kit';

/**
 * Esqueleto genérico de un listado o formulario, para el hueco `[fallback]`
 * de `<boneyard-skeleton>` o para lo que no se envuelve en boneyard.
 *
 * El patrón de carga de la app es boneyard: cada listado tiene su esqueleto
 * capturado de la página real. Mientras una página no tiene el suyo
 * (`npx boneyard-js build`), boneyard no pinta nada y la página se quedaba en
 * blanco o con un spinner propio. Esto la cubre con la misma forma de un
 * listado: filas en una tarjeta o una rejilla de tarjetas.
 *
 * ```html
 * <boneyard-skeleton name="forms-list" [loading]="loading()">
 *   <app-list-skeleton fallback />
 *   …contenido…
 * </boneyard-skeleton>
 * ```
 */
@Component({
  selector: 'app-list-skeleton',
  imports: [TuiSkeleton],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', class: 'block' },
  template: `
    @if (variant() === 'dashboard') {
      <div class="space-y-6">
        <div class="grid grid-cols-2 gap-4 lg:grid-cols-4">
          @for (item of items(); track item) {
            <div class="data-card space-y-3 p-4">
              <p class="text-xs" [tuiSkeleton]="'Indicador'"></p>
              <p class="text-2xl lg:text-3xl" [tuiSkeleton]="'0.000 €'"></p>
            </div>
          }
        </div>
        <div class="data-card">
          <div class="h-72 rounded-md" [tuiSkeleton]="true"></div>
        </div>
      </div>
    } @else if (variant() === 'form') {
      <div class="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div class="space-y-6 lg:col-span-2">
          @for (item of items(); track item) {
            <div class="data-card space-y-5">
              <p class="text-[18px]" [tuiSkeleton]="'Título de la sección'"></p>
              <div class="h-14 rounded-md" [tuiSkeleton]="true"></div>
              <div class="h-14 rounded-md" [tuiSkeleton]="true"></div>
            </div>
          }
        </div>
        <div class="data-card space-y-4">
          <p class="text-[18px]" [tuiSkeleton]="'Logo'"></p>
          <div class="h-40 rounded-md" [tuiSkeleton]="true"></div>
        </div>
      </div>
    } @else if (variant() === 'cards') {
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        @for (item of items(); track item) {
          <div class="overflow-hidden rounded-lg border border-line bg-surface-0 dark:bg-surface-800">
            <div class="h-40" [tuiSkeleton]="true"></div>
            <div class="space-y-2 p-4">
              <p class="text-[14.5px]" [tuiSkeleton]="'Nombre de la receta'"></p>
              <p class="text-[13px]" [tuiSkeleton]="'4 personas · 30 min'"></p>
            </div>
          </div>
        }
      </div>
    } @else {
      <div class="data-card">
        @for (item of items(); track item) {
          <div class="flex items-center gap-4 border-b border-line px-5 py-4 last:border-b-0">
            <span class="size-9 shrink-0 rounded-full" [tuiSkeleton]="true"></span>
            <div class="min-w-0 flex-1 space-y-1.5">
              <p class="text-[14px]" [tuiSkeleton]="'Nombre del elemento'"></p>
              <p class="text-[12px]" [tuiSkeleton]="'Descripción breve de una línea'"></p>
            </div>
            <span class="hidden text-[13px] sm:inline" [tuiSkeleton]="'Estado'"></span>
          </div>
        }
      </div>
    }
  `,
})
export class ListSkeleton {
  /**
   * Filas en una tarjeta (tablas, listas), rejilla de tarjetas, tarjetas de
   * formulario (ajustes) en dos columnas, o fila de indicadores con gráfico
   * (métricas). En `dashboard`, `count` es el número de indicadores.
   */
  readonly variant = input<'rows' | 'cards' | 'form' | 'dashboard'>('rows');
  readonly count = input(6);

  protected readonly items = computed(() => Array.from({ length: this.count() }, (_, index) => index));
}
