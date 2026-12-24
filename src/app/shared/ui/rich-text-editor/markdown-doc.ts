import type { JSONContent } from '@tiptap/core';

import { MarkdownBlock, MarkdownInline, parseMarkdown, safeHref } from '../markdown-view/markdown.parse';
import { serializeMarkdown } from '../markdown-view/markdown.serialize';

/** Los niveles 5 y 6 no se distinguen en la vista: se editan como nivel 4. */
export const HEADING_LEVELS = [1, 2, 3, 4] as const;

/** Markdown → documento del editor. */
export function markdownToDoc(markdown: string | null | undefined): JSONContent {
  const content = parseMarkdown(markdown).map(blockToNode);
  return { type: 'doc', content: content.length > 0 ? content : [{ type: 'paragraph' }] };
}

/** Documento del editor → markdown. */
export function docToMarkdown(doc: JSONContent): string {
  return serializeMarkdown((doc.content ?? []).flatMap(nodeToBlocks));
}

function blockToNode(block: MarkdownBlock): JSONContent {
  switch (block.kind) {
    case 'heading':
      return {
        type: 'heading',
        attrs: { level: Math.min(block.level, HEADING_LEVELS.length) },
        content: inlinesToNodes(block.inlines),
      };
    case 'paragraph':
      return paragraph(block.inlines);
    case 'quote':
      return { type: 'blockquote', content: [paragraph(block.inlines)] };
    case 'list':
      return {
        type: block.ordered ? 'orderedList' : 'bulletList',
        ...(block.ordered ? { attrs: { start: Number(block.items[0]?.marker ?? 1) } } : {}),
        content: block.items.map((item) => ({ type: 'listItem', content: [paragraph(item.inlines)] })),
      };
    case 'code':
      return { type: 'codeBlock', content: block.text ? [{ type: 'text', text: block.text }] : [] };
    case 'hr':
      return { type: 'horizontalRule' };
  }
}

function paragraph(inlines: readonly MarkdownInline[]): JSONContent {
  return { type: 'paragraph', content: inlinesToNodes(inlines) };
}

function inlinesToNodes(inlines: readonly MarkdownInline[]): JSONContent[] {
  return inlines.flatMap((segment) => {
    const marks: NonNullable<JSONContent['marks']> = [];
    if (segment.code) {
      marks.push({ type: 'code' });
    } else {
      if (segment.href) marks.push({ type: 'link', attrs: { href: segment.href } });
      if (segment.bold) marks.push({ type: 'bold' });
      if (segment.italic) marks.push({ type: 'italic' });
    }
    return segment.text
      .replace(/\u200B/g, '')
      .split(/(\n)/)
      .filter(Boolean)
      .map((text): JSONContent => (text === '\n' ? { type: 'hardBreak' } : { type: 'text', text, marks }));
  });
}

function nodeToBlocks(node: JSONContent): MarkdownBlock[] {
  const children = node.content ?? [];
  switch (node.type) {
    case 'heading':
      return [{ kind: 'heading', level: Number(node.attrs?.['level'] ?? 1), inlines: nodesToInlines(children) }];
    case 'paragraph':
      return [{ kind: 'paragraph', inlines: nodesToInlines(children) }];
    case 'blockquote':
      return children.map((child) => ({ kind: 'quote', inlines: nodesToInlines(child.content ?? []) }));
    case 'bulletList':
    case 'orderedList': {
      const ordered = node.type === 'orderedList';
      const start = Number(node.attrs?.['start'] ?? 1);
      const filled = children
        .map((item) => nodesToInlines((item.content ?? []).flatMap((child) => child.content ?? [])))
        .filter((inlines) => inlines.some((segment) => segment.text.trim()));
      if (filled.length === 0) return [];
      return [
        {
          kind: 'list',
          ordered,
          items: filled.map((inlines, index) => ({ marker: ordered ? String(start + index) : null, inlines })),
        },
      ];
    }
    case 'codeBlock':
      return [{ kind: 'code', text: children.map((child) => child.text ?? '').join('') }];
    case 'horizontalRule':
      return [{ kind: 'hr' }];
    default:
      return [];
  }
}

function nodesToInlines(nodes: readonly JSONContent[]): MarkdownInline[] {
  return nodes.map((node) => {
    const mark = (type: string) => node.marks?.find((candidate) => candidate.type === type);
    return {
      text: node.type === 'hardBreak' ? '\n' : (node.text ?? '').replace(/\n/g, ' '),
      bold: !!mark('bold'),
      italic: !!mark('italic'),
      code: !!mark('code'),
      href: safeHref(String(mark('link')?.attrs?.['href'] ?? '')),
    };
  });
}
