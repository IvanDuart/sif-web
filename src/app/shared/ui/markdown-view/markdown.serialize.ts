import { MarkdownBlock, MarkdownInline } from './markdown.parse';

/**
 * Inverso de `parseMarkdown`: escribe los bloques como markdown estándar. Lo
 * usa el editor visual, que trabaja con formato y guarda markdown.
 *
 * El texto literal que se confundiría con marcado se escapa con `\`, pero solo
 * cuando hace falta: el mismo texto lo lee también la app del paciente.
 */
export function serializeMarkdown(blocks: readonly MarkdownBlock[]): string {
  return blocks.map(serializeBlock).filter(Boolean).join('\n\n');
}

function serializeBlock(block: MarkdownBlock): string {
  switch (block.kind) {
    case 'heading': {
      const text = serializeInlines(block.inlines).replace(/\s+/g, ' ');
      return text && `${'#'.repeat(block.level)} ${text}`;
    }
    case 'paragraph':
      return textLines(block.inlines).join('  \n');
    case 'quote':
      return textLines(block.inlines)
        .map((line) => `> ${line}`)
        .join('  \n');
    case 'list':
      return block.items
        .map((item) => ({ marker: item.marker === null ? '-' : `${item.marker}.`, lines: textLines(item.inlines) }))
        .filter((item) => item.lines.length > 0)
        .map((item) => `${item.marker} ${item.lines.join(`  \n${' '.repeat(item.marker.length + 1)}`)}`)
        .join('\n');
    case 'code':
      return block.text.trim() && `\`\`\`\n${block.text}\n\`\`\``;
    case 'hr':
      return '---';
  }
}

/** Una entrada por línea visible; las vacías no se pueden representar y se omiten. */
function textLines(inlines: readonly MarkdownInline[]): string[] {
  return serializeInlines(inlines)
    .split('\n')
    .map((line) => escapeLineStart(line.trim()))
    .filter(Boolean);
}

/** Evita que un párrafo que empieza por «1. » o «- » se convierta en lista. */
function escapeLineStart(line: string): string {
  return line.replace(/^(#{1,6}\s|[-+]\s|>|-{3,}$)/, '\\$1').replace(/^(\d+)([.)]\s)/, '$1\\$2');
}

function escapeText(text: string, inLink: boolean): string {
  const escaped = text
    .replace(/[\\`]/g, '\\$&')
    // Un `*` entre espacios nunca abre ni cierra énfasis; un `_` entre letras, tampoco.
    .replace(/(?<!\s)\*|\*(?!\s)/g, '\\*')
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, '\\_')
    .replace(/<(?=[a-z/!?])/gi, '\\<');
  return inLink ? escaped.replace(/[[\]]/g, '\\$&') : escaped.replace(/\](?=\(|$)/g, '\\]');
}

function escapeHref(href: string): string {
  return href.replace(/[\s()]/g, (char) => (char === '(' ? '%28' : char === ')' ? '%29' : '%20'));
}

function serializeInlines(inlines: readonly MarkdownInline[]): string {
  let out = '';
  let i = 0;
  while (i < inlines.length) {
    const href = inlines[i].href;
    const run: MarkdownInline[] = [];
    while (i < inlines.length && inlines[i].href === href) run.push(inlines[i++]);

    if (href === null) {
      out += serializeStyled(run, false);
      continue;
    }
    // Un enlace no puede contener saltos de línea en su texto.
    const label = serializeStyled(run.map((s) => ({ ...s, text: s.text.replace(/\n/g, ' ') })), true);
    if (label.trim()) out += `[${label}](${escapeHref(href)})`;
  }
  return out;
}

type Delimiter = '**' | '*';

/** Separa los espacios y saltos: las marcas no pueden tocarlos por dentro. */
function splitEdges(segments: readonly MarkdownInline[]): MarkdownInline[] {
  const pieces = segments.flatMap((segment) =>
    segment.code
      ? [segment]
      : segment.text
          .split(/(^\s+|\s+$|\s*\n\s*)/)
          .filter(Boolean)
          .map((text) => ({ ...segment, text }))
  );
  return pieces.map((piece, index) => {
    if (piece.code || piece.text.trim()) return piece;
    // Un espacio solo lleva formato si lo comparten los dos lados.
    const previous = pieces.slice(0, index).reverse().find((p) => p.text.trim());
    const next = pieces.slice(index + 1).find((p) => p.text.trim());
    const inside = !piece.text.includes('\n');
    return {
      ...piece,
      bold: inside && !!previous?.bold && !!next?.bold,
      italic: inside && !!previous?.italic && !!next?.italic,
    };
  });
}

function serializeStyled(segments: readonly MarkdownInline[], inLink: boolean): string {
  const pieces = splitEdges(segments);
  const has = (piece: MarkdownInline | undefined, mark: Delimiter): boolean =>
    !!piece && (mark === '**' ? piece.bold : piece.italic);
  /** Cuántos tramos seguidos conservan la marca: la más larga se abre por fuera. */
  const reach = (from: number, mark: Delimiter): number => {
    let end = from;
    while (has(pieces[end], mark)) end++;
    return end;
  };

  const open: Delimiter[] = [];
  let out = '';
  for (let i = 0; i <= pieces.length; i++) {
    const piece = pieces[i];
    let closed = false;
    while (open.some((mark) => !has(piece, mark))) {
      out += open.pop();
      closed = true;
    }
    if (!piece) break;

    const opening = (['**', '*'] as const)
      .filter((mark) => has(piece, mark) && !open.includes(mark))
      .sort((a, b) => reach(i, b) - reach(i, a));
    // Cierre y apertura pegados («**a***b*») son ambiguos: los separa un
    // espacio de ancho cero.
    if (closed && opening.length > 0) out += '\u200B';
    out += opening.join('');
    open.push(...opening);

    out += piece.code && !piece.text.includes('`') ? `\`${piece.text}\`` : escapeText(piece.text, inLink);
  }
  return out;
}
