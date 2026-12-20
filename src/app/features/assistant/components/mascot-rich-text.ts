import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Router } from '@angular/router';

import { isAppPath, parseRichText } from './rich-text.parse';

/**
 * Pinta el texto del asistente con el markdown mínimo que usa el modelo
 * (`**negrita**`, `*cursiva*`, `` `código` ``, `[enlaces](/ruta)` y saltos de
 * línea).
 *
 * Se renderiza por tramos, nunca con `innerHTML`: el contenido llega del
 * backend/LLM y así no puede inyectar marcado.
 *
 * Un enlace a una ruta de la aplicación va por el router (el `MascotLink` de
 * alkimia): la página no se recarga y lo que hay abierto, el panel incluido,
 * sigue abierto. Uno de fuera se abre en otra pestaña.
 */
@Component({
  selector: 'app-mascot-rich-text',
  standalone: true,
  imports: [NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (line of lines(); track $index; let first = $first) {
    @if (!first) {
      <br />
    }
    @for (segment of line; track $index) {
      @if (segment.href; as href) {
        @if (inApp(href)) {
          <a class="rich-link" [href]="href" (click)="follow($event, href)"><ng-container
            *ngTemplateOutlet="styled; context: { $implicit: segment }" /></a>
        } @else {
          <a class="rich-link" [href]="href" target="_blank" rel="noopener noreferrer"><ng-container
            *ngTemplateOutlet="styled; context: { $implicit: segment }" /></a>
        }
      } @else {
        <ng-container *ngTemplateOutlet="styled; context: { $implicit: segment }" />
      }
    }
  }
  <ng-template #styled let-segment>
    @if (segment.code) {
      <code class="rich-code">{{ segment.text }}</code>
    } @else if (segment.bold && segment.italic) {
      <strong><em>{{ segment.text }}</em></strong>
    } @else if (segment.bold) {
      <strong>{{ segment.text }}</strong>
    } @else if (segment.italic) {
      <em>{{ segment.text }}</em>
    } @else {
      <span>{{ segment.text }}</span>
    }
  </ng-template>`,
  styles: [`
    :host { display: inline; }

    strong { font-weight: 600; }

    .rich-link {
      color: var(--tui-text-action, currentColor);
      text-decoration: underline;
      text-underline-offset: 2px;
    }

    .rich-code {
      padding: 1px 4px;
      border-radius: 4px;
      background: var(--primary-soft, rgb(0 0 0 / 6%));
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 0.92em;
    }
  `],
})
export class MascotRichText {
  private readonly router = inject(Router);

  readonly text = input<string | null | undefined>('');
  protected readonly lines = computed(() => parseRichText(this.text()));

  protected inApp(href: string): boolean {
    return isAppPath(href);
  }

  protected follow(event: MouseEvent, href: string): void {
    // Ctrl/⌘/Mayús o el botón central: lo de siempre, otra pestaña o ventana.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    void this.router.navigateByUrl(href);
  }
}
