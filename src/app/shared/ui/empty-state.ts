import { Component, booleanAttribute, input, output, ChangeDetectionStrategy } from '@angular/core';
import { TuiButton } from '@taiga-ui/core';

@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: true,
  imports: [TuiButton],
  templateUrl: './empty-state.html'
})
export class EmptyState {
  icon = input('fa-solid fa-inbox');
  title = input.required<string>();
  description = input.required<string>();
  actionLabel = input<string>();
  actionIcon = input('fa-solid fa-plus');
  /**
   * Versión en línea, para un hueco dentro de una página con más cosas (p. ej.
   * «Tu día» del panel): una franja baja en vez de un bloque de media pantalla.
   * Su título no es un `<h2>`, porque ya va bajo el título de la sección.
   */
  compact = input(false, { transform: booleanAttribute });
  action = output<void>();
}
