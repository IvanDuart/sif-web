import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, ViewEncapsulation } from '@angular/core';

import { MarkdownBlock, MarkdownInline, parseMarkdown } from './markdown.parse';

/**
 * Pinta los tramos en línea del markdown mínimo. Componente aparte para no
 * repetir la misma cascada `@if` en cada tipo de bloque.
 */
@Component({
  selector: 'app-markdown-inline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet],
  // Sin espacios alrededor de cada tramo: se pintarían («**nota**.» → «nota .»).
  template: `@for (segment of inlines(); track $index) {@if (segment.href) {<a [href]="segment.href" target="_blank" rel="noopener noreferrer"><ng-container [ngTemplateOutlet]="styled" [ngTemplateOutletContext]="{ $implicit: segment }" /></a>} @else {<ng-container [ngTemplateOutlet]="styled" [ngTemplateOutletContext]="{ $implicit: segment }" />}}<ng-template #styled let-segment>@if (segment.code) {<code>{{ segment.text }}</code>} @else if (segment.bold && segment.italic) {<strong><em>{{ segment.text }}</em></strong>} @else if (segment.bold) {<strong>{{ segment.text }}</strong>} @else if (segment.italic) {<em>{{ segment.text }}</em>} @else {{{ segment.text }}}</ng-template>`,
  styles: `:host { white-space: pre-line; }`,
})
export class MarkdownInlineText {
  readonly inlines = input.required<MarkdownInline[]>();
}

/**
 * Vista de un texto markdown (documento de consentimiento, vista previa del
 * editor). Renderiza bloques en plantilla Angular, sin `innerHTML`.
 */
@Component({
  selector: 'app-markdown-view',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MarkdownInlineText],
  template: `<div class="markdown-body">
    @for (block of blocks(); track $index) {
      @if (block.kind === 'heading') {
        @if (block.level === 1) {
          <h2 class="lead"><app-markdown-inline [inlines]="block.inlines" /></h2>
        } @else if (block.level === 2) {
          <h2><app-markdown-inline [inlines]="block.inlines" /></h2>
        } @else if (block.level === 3) {
          <h3><app-markdown-inline [inlines]="block.inlines" /></h3>
        } @else {
          <h4><app-markdown-inline [inlines]="block.inlines" /></h4>
        }
      } @else if (block.kind === 'paragraph') {
        <p><app-markdown-inline [inlines]="block.inlines" /></p>
      } @else if (block.kind === 'list') {
        @if (block.ordered) {
          <ol [attr.start]="block.items[0]?.marker">
            @for (item of block.items; track $index) {
              <li><app-markdown-inline [inlines]="item.inlines" /></li>
            }
          </ol>
        } @else {
          <ul>
            @for (item of block.items; track $index) {
              <li><app-markdown-inline [inlines]="item.inlines" /></li>
            }
          </ul>
        }
      } @else if (block.kind === 'quote') {
        <blockquote><app-markdown-inline [inlines]="block.inlines" /></blockquote>
      } @else if (block.kind === 'code') {
        <pre><code>{{ block.text }}</code></pre>
      } @else {
        <hr />
      }
    }
    @if (blocks().length === 0) {
      <p class="empty">—</p>
    }
  </div>`,
  // La hoja la comparte el editor visual: lo que se ve al redactar es lo que verá el paciente.
  encapsulation: ViewEncapsulation.None,
  styleUrl: './markdown-body.css',
})
export class MarkdownView {
  readonly text = input<string | null | undefined>('');

  protected readonly blocks = computed<MarkdownBlock[]>(() => parseMarkdown(this.text()));
}
