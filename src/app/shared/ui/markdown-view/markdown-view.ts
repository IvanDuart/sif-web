import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { MarkdownBlock, MarkdownInline, parseMarkdown } from './markdown.parse';

/**
 * Pinta los tramos en línea del markdown mínimo. Componente aparte para no
 * repetir la misma cascada `@if` en cada tipo de bloque.
 */
@Component({
  selector: 'app-markdown-inline',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `@for (segment of inlines(); track $index) {
    @if (segment.code) {
      <code>{{ segment.text }}</code>
    } @else if (segment.href) {
      <a [href]="segment.href" target="_blank" rel="noopener noreferrer">{{ segment.text }}</a>
    } @else if (segment.bold && segment.italic) {
      <strong><em>{{ segment.text }}</em></strong>
    } @else if (segment.bold) {
      <strong>{{ segment.text }}</strong>
    } @else if (segment.italic) {
      <em>{{ segment.text }}</em>
    } @else {
      {{ segment.text }}
    }
  }`,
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
        @if (block.level <= 2) {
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
          <ol>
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
  styles: [
    `
      :host {
        display: block;
        color: inherit;
      }

      .markdown-body {
        font-size: 0.9rem;
        line-height: 1.6;
        overflow-wrap: anywhere;
      }

      h2,
      h3,
      h4 {
        margin: 1.1em 0 0.4em;
        font-weight: 700;
        line-height: 1.25;
      }

      h2 {
        font-size: 1.35rem;
      }

      h3 {
        font-size: 1.15rem;
      }

      h4 {
        font-size: 1rem;
      }

      p {
        margin: 0.6em 0;
      }

      ul,
      ol {
        margin: 0.6em 0;
        padding-left: 1.3rem;
      }

      ul {
        list-style: disc;
      }

      ol {
        list-style: decimal;
      }

      li {
        margin: 0.2em 0;
      }

      blockquote {
        margin: 0.75em 0;
        padding-left: 0.85rem;
        border-left: 3px solid var(--primary, #059669);
        opacity: 0.85;
      }

      pre {
        margin: 0.75em 0;
        padding: 0.7rem 0.85rem;
        border-radius: 8px;
        background: var(--primary-soft, rgb(0 0 0 / 6%));
        overflow-x: auto;
      }

      code {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 0.92em;
      }

      :not(pre) > code {
        padding: 1px 4px;
        border-radius: 4px;
        background: var(--primary-soft, rgb(0 0 0 / 6%));
      }

      a {
        color: var(--primary, #059669);
        text-decoration: underline;
      }

      hr {
        margin: 1rem 0;
        border: 0;
        border-top: 1px solid rgb(0 0 0 / 12%);
      }

      .empty {
        opacity: 0.6;
      }
    `,
  ],
})
export class MarkdownView {
  readonly text = input<string | null | undefined>('');

  protected readonly blocks = computed<MarkdownBlock[]>(() => parseMarkdown(this.text()));
}
