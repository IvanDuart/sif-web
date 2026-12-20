import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiButton, type TuiDialogContext } from '@taiga-ui/core';

/** A qué parte de la serie se aplica un cambio. */
export type SeriesScope = 'THIS' | 'FOLLOWING';

export interface SeriesScopeData {
  /** Clave i18n de la explicación (cita o nota). */
  hintKey?: string;
}

/**
 * Pregunta, al editar una entrada de una serie, si el cambio es solo para
 * ella o para ella y las siguientes (como Google Calendar). Cerrar el diálogo
 * no elige nada.
 */
@Component({
  selector: 'app-series-scope-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, TuiButton],
  template: `
    <div *transloco="let t" class="flex flex-col gap-4">
      <p class="text-sm text-surface-600 dark:text-surface-300">
        {{ t(context.data?.hintKey ?? 'recurrence.scope_hint') }}
      </p>
      <div class="flex flex-col gap-2">
        <button tuiButton type="button" appearance="secondary" size="m" (click)="choose('THIS')">
          <i class="fa-regular fa-calendar mr-2" aria-hidden="true"></i>{{ t('recurrence.scope_this') }}
        </button>
        <button tuiButton type="button" appearance="primary" size="m" (click)="choose('FOLLOWING')">
          <i class="fa-solid fa-forward mr-2" aria-hidden="true"></i>{{ t('recurrence.scope_following') }}
        </button>
      </div>
    </div>
  `,
})
export class SeriesScopeDialog {
  readonly context = injectContext<TuiDialogContext<SeriesScope, SeriesScopeData | undefined>>();

  choose(scope: SeriesScope): void {
    this.context.completeWith(scope);
  }
}
