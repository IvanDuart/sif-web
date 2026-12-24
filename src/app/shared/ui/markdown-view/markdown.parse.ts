/**
 * Markdown mínimo para los textos de consentimiento.
 *
 * Se renderiza por tramos en plantillas Angular, nunca con `innerHTML`: el
 * texto lo escribe el centro, pero no hay motivo para inyectar marcado. Cubre
 * lo que se usa en un documento legal: encabezados, párrafos, listas, citas,
 * bloques de código, separadores y formato en línea (negrita, cursiva, código
 * y enlaces `http(s)`/`mailto`). Un `\n` dentro de un tramo es un salto forzado.
 *
 * El camino inverso está en `markdown.serialize.ts`: lo que se añada aquí debe
 * poder escribirse allí, o el editor visual lo perdería al guardar.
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
export function safeHref(url: string): string | null {
  const trimmed = url.trim();
  return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : null;
}

/** Un carácter cualquiera o uno escapado con barra invertida (`\*`). */
const ATOM = String.raw`(?:\\.|[^\n\\])`;

/**
 * Con guiones bajos solo cuenta el énfasis que no está pegado a letras o números, como en
 * CommonMark: `nombre__del__campo` o `snake_case` se quedan como texto, igual que las líneas de
 * firma (`______`). Con asteriscos sí vale dentro de una palabra. Las marcas no pueden tocar un
 * espacio por dentro (`5 * 3 * 2` no es cursiva).
 *
 * La cursiva va antes que la negrita para que `***a** b*` se lea como cursiva con negrita dentro.
 */
const INLINE_PATTERN_SOURCE = [
  String.raw`\\([!-/:-@\[-\x60{-~])`,
  String.raw`\x60([^\x60\n]+)\x60`,
  String.raw`\[((?:\\.|[^\]\[\\\n])+)\]\(([^)\s]+)\)`,
  String.raw`\*(?!\s)((?:\\.|\*\*(?:\\.|[^\n\\*])+\*\*|[^\n\\*])+?)(?<!\s)\*(?!\*)`,
  String.raw`(?<![\p{L}\p{N}_])_(?![\s_])(${ATOM}+?)(?<![\s_])_(?![\p{L}\p{N}_])`,
  String.raw`\*\*(?!\s)(${ATOM}+?)(?<!\s)\*\*(?!\*)`,
  String.raw`(?<![\p{L}\p{N}_])__(?![\s_])(${ATOM}+?)(?<![\s_])__(?![\p{L}\p{N}_])`,
].join('|');

type InlineStyle = Omit<MarkdownInline, 'text'>;

function sameStyle(a: InlineStyle, b: InlineStyle): boolean {
  return a.bold === b.bold && a.italic === b.italic && a.code === b.code && a.href === b.href;
}

function collectInlines(text: string, style: InlineStyle, out: MarkdownInline[]): void {
  const push = (value: string, own: InlineStyle = style): void => {
    if (!value) return;
    const last = out[out.length - 1];
    if (last && sameStyle(last, own)) last.text += value;
    else out.push({ ...own, text: value });
  };

  // Una expresión por llamada: la función es recursiva y `lastIndex` es estado.
  const pattern = new RegExp(INLINE_PATTERN_SOURCE, 'gu');
  let cursor = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    push(text.slice(cursor, match.index));
    const [whole, escaped, code, label, url, italicA, italicB, boldA, boldB] = match;
    const italic = italicA ?? italicB;
    const bold = boldA ?? boldB;

    if (escaped !== undefined) {
      push(escaped);
    } else if (code !== undefined) {
      push(code, { ...style, code: true });
    } else if (label !== undefined) {
      const href = safeHref(url);
      if (href) collectInlines(label, { ...style, href }, out);
      else push(whole);
    } else if (italic !== undefined) {
      collectInlines(italic, { ...style, italic: true }, out);
    } else if (bold !== undefined) {
      collectInlines(bold, { ...style, bold: true }, out);
    }
    cursor = pattern.lastIndex;
  }
  push(text.slice(cursor));
}

export function parseMarkdownInline(text: string): MarkdownInline[] {
  const out: MarkdownInline[] = [];
  collectInlines(text, { bold: false, italic: false, code: false, href: null }, out);
  return out.length > 0 ? out : [plain(text)];
}

/** Salto de línea forzado: dos espacios o una barra invertida al final de la línea. */
const HARD_BREAK = /( {2,}|\\)$/;

/** Une líneas del mismo párrafo: con espacio, o con `\n` si hay salto forzado. */
function joinLines(rawLines: readonly string[]): string {
  return rawLines
    .map((line, index) => {
      if (index === rawLines.length - 1) return line.trim();
      return HARD_BREAK.test(line) ? `${line.replace(HARD_BREAK, '').trim()}\n` : `${line.trim()} `;
    })
    .join('');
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
        quote.push(lines[i].trimStart().replace(/^>\s?/, ''));
        i++;
      }
      blocks.push({ kind: 'quote', inlines: parseMarkdownInline(joinLines(quote)) });
      continue;
    }

    const listItem = LIST_ITEM.exec(trimmed);
    if (listItem) {
      const ordered = /^\d/.test(listItem[1]);
      const items: MarkdownListItem[] = [];
      while (i < lines.length) {
        const item = LIST_ITEM.exec(lines[i].trim());
        if (!item || /^\d/.test(item[1]) !== ordered) break;
        // Las líneas siguientes que no abren otro bloque son continuación del punto.
        const itemLines = [lines[i].trimStart().replace(/^([-*+]|\d+[.)])\s+/, '')];
        i++;
        while (i < lines.length && lines[i].trim() && !isSpecialLine(lines[i].trim())) {
          itemLines.push(lines[i]);
          i++;
        }
        items.push({
          marker: ordered ? item[1].replace(/[.)]$/, '') : null,
          inlines: parseMarkdownInline(joinLines(itemLines)),
        });
      }
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }

    const paragraph: string[] = [];
    while (i < lines.length) {
      const line = lines[i].trim();
      if (!line || isSpecialLine(line)) break;
      paragraph.push(lines[i]);
      i++;
    }

    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', inlines: parseMarkdownInline(joinLines(paragraph)) });
    } else {
      // Salvaguarda: ninguna rama anterior lo consumió.
      i++;
    }
  }

  return blocks;
}
