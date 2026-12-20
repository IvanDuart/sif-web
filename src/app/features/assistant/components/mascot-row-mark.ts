import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { TuiBadge } from '@taiga-ui/kit';

import { RowMarksService } from '../copilot/row-marks.service';

/**
 * Dónde una fila de un listado cuenta que salió de un formulario que preparó
 * Nuti: «Nuevo» si se creó, «Modificado» si se cambió (el `CopilotRowMark` de
 * alkimia). Va justo después del título de la fila y no ocupa nada si no hay
 * marca.
 */
@Component({
  selector: 'app-mascot-row-mark',
  standalone: true,
  imports: [TuiBadge, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@if (kind(); as kind) {
    <span tuiBadge size="s" appearance="info" class="mascot-row-mark" [attr.data-mascot-row-mark]="kind">
      <i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>
      {{ (kind === 'new' ? 'assistant.row_mark_new' : 'assistant.row_mark_changed') | transloco }}
    </span>
  }`,
  styles: [`
    :host { display: contents; }
    .mascot-row-mark { margin-inline-start: 0.5rem; vertical-align: middle; }
    .mascot-row-mark i { margin-inline-end: 0.25rem; font-size: 0.7em; }
  `],
})
export class MascotRowMark {
  private readonly marks = inject(RowMarksService);

  /** El id de lo que pinta la fila. */
  readonly id = input.required<string | null | undefined>();

  protected readonly kind = computed(() => {
    const id = this.id();
    return id ? (this.marks.byId().get(id) ?? null) : null;
  });
}
