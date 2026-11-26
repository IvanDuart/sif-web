/**
 * Markdown mínimo para los textos de consentimiento.
 *
 * Se renderiza por tramos en plantillas Angular, nunca con `innerHTML`: el
 * texto lo escribe el centro, pero no hay motivo para inyectar marcado. Cubre
 * lo que se usa en un documento legal: encabezados, párrafos, listas, citas,
 * bloques de código, separadores y formato en línea (negrita, cursiva, código
 * y enlaces `http(s)`/`mailto`).
 */

export interface MarkdownInline {
  text: string;
  bold: boolean;
  italic: boolean;
  code: boolean;
  href: string | null;
}

export interface MarkdownListItem {
  /** Número original en listas ordenadas; `null` en las no ordenadas. */
  marker: string | null;
  inlines: MarkdownInline[];
}

export type MarkdownBlock =
  | { kind: 'heading'; level: number; inlines: MarkdownInline[] }
  | { kind: 'paragraph'; inlines: MarkdownInline[] }
  | { kind: 'list'; ordered: boolean; items: MarkdownListItem[] }
  | { kind: 'quote'; inlines: MarkdownInline[] }
  | { kind: 'code'; text: string }
  | { kind: 'hr' };

const HEADING = /^(#{1,6})\s+(.+)$/;
const LIST_ITEM = /^([-*+]|\d+[.)])\s+(.+)$/;
const HR = /^(-{3,}|\*{3,}|_{3,})$/;

function plain(text: string): MarkdownInline {
  return { text, bold: false, italic: false, code: false, href: null };
}

/** Solo esquemas seguros: el resto se pinta como texto. */
function safeHref(url: string): string | null {
  const trimmed = url.trim();
  return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : null;
}

/**
 * Con guiones bajos solo cuenta el énfasis que no está pegado a letras o números, como en
 * CommonMark: `nombre__del__campo` o `snake_case` se quedan como texto. Con asteriscos sí vale
 * dentro de una palabra.
 */
const INLINE_PATTERN = new RegExp(
  [
    String.raw`\*\*([^\n]+?)\*\*`,
    String.raw`(?<![\p{L}\p{N}_])__([^\n]+?)__(?![\p{L}\p{N}_])`,
    String.raw`\*([^\n]+?)\*`,
    String.raw`(?<![\p{L}\p{N}_])_([^\n]+?)_(?![\p{L}\p{N}_])`,
    String.raw`\x60([^\x60\n]+)\x60`,
    String.raw`\[([^\]]+)\]\(([^)\s]+)\)`,
  ].join('|'),
  'gu'
);

export function parseMarkdownInline(text: string): MarkdownInline[] {
  const out: MarkdownInline[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;

  INLINE_PATTERN.lastIndex = 0;
  while ((match = INLINE_PATTERN.exec(text)) !== null) {
    if (match.index > cursor) out.push(plain(text.slice(cursor, match.index)));

    const bold = match[1] ?? match[2];
    const italic = match[3] ?? match[4];
    if (bold !== undefined) {
      out.push({ text: bold, bold: true, italic: false, code: false, href: null });
    } else if (italic !== undefined) {
      out.push({ text: italic, bold: false, italic: true, code: false, href: null });
    } else if (match[5] !== undefined) {
      out.push({ text: match[5], bold: false, italic: false, code: true, href: null });
    } else if (match[6] !== undefined) {
      const href = safeHref(match[7] ?? '');
      out.push(href ? { text: match[6], bold: false, italic: false, code: false, href } : plain(match[0]));
    }

    cursor = INLINE_PATTERN.lastIndex;
  }

  if (cursor < text.length) out.push(plain(text.slice(cursor)));
  return out.length > 0 ? out : [plain(text)];
}

function isSpecialLine(line: string): boolean {
  return (
    HEADING.test(line) ||
    LIST_ITEM.test(line) ||
    HR.test(line) ||
    line.startsWith('>') ||
    line.startsWith('```')
  );
}

export function parseMarkdown(markdown: string | null | undefined): MarkdownBlock[] {
  const lines = (markdown ?? '').replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i++;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        code.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ kind: 'code', text: code.join('\n') });
      continue;
    }

    const heading = HEADING.exec(trimmed);
    if (heading) {
      blocks.push({
        kind: 'heading',
        level: heading[1].length,
        inlines: parseMarkdownInline(heading[2].trim()),
      });
      i++;
      continue;
    }

    if (HR.test(trimmed)) {
      blocks.push({ kind: 'hr' });
      i++;
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quote.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ kind: 'quote', inlines: parseMarkdownInline(quote.join(' ')) });
      continue;
    }

    const listItem = LIST_ITEM.exec(trimmed);
    if (listItem) {
      const ordered = /^\d/.test(listItem[1]);
      const items: MarkdownListItem[] = [];
      while (i < lines.length) {
        const item = LIST_ITEM.exec(lines[i].trim());
        if (!item || /^\d/.test(item[1]) !== ordered) break;
        items.push({
          marker: ordered ? item[1].replace(/[.)]$/, '') : null,
          inlines: parseMarkdownInline(item[2].trim()),
        });
        i++;
      }
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line || isSpecialLine(line)) break;
      paragraph.push(line);
      i++;
    }

    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', inlines: parseMarkdownInline(paragraph.join(' ')) });
    } else {
      // Salvaguarda: ninguna rama anterior lo consumió.
      i++;
    }
  }

  return blocks;
}
