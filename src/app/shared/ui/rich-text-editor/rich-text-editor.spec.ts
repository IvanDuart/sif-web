import { Component, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { Editor } from '@tiptap/core';

import { MarkdownInline, parseMarkdown, parseMarkdownInline } from '../markdown-view/markdown.parse';
import { serializeMarkdown } from '../markdown-view/markdown.serialize';
import { MarkdownView } from '../markdown-view/markdown-view';
import { docToMarkdown, markdownToDoc } from './markdown-doc';
import { normalizeHref, RichTextEditor } from './rich-text-editor';

const roundTrip = (markdown: string) => docToMarkdown(markdownToDoc(markdown));
const seg = (text: string, marks: Partial<MarkdownInline> = {}): MarkdownInline => ({
  text, bold: false, italic: false, code: false, href: null, ...marks,
});

describe('markdown del editor', () => {
  it('conserva un documento con todo el formato', () => {
    const source = [
      '# Título', 'Texto con **negrita**, *cursiva* y [web](https://ejemplo.es).', '## Datos',
      '- uno\n- dos', '1. a\n2. b', '> cita', 'Línea  \notra línea', '---', '```\ncódigo\n```',
    ].join('\n\n');
    expect(roundTrip(source)).toBe(source);
  });

  it('conserva el número con el que empieza una lista', () => {
    expect(roundTrip('1. a\n\ntexto\n\n2. b')).toBe('1. a\n\ntexto\n\n2. b');
  });

  const literals = [
    '1. no es lista', '- guion', '# almohadilla', '> mayor', '---', '***', '*asteriscos*', '**x**',
    'Firma: ________', '____', '_hola_', 'snake_case', '5 * 3 * 2', '[web](https://x.es)', '[Nombre]',
    'C:\\ruta\\*', '`código`', '<b>x</b>', '\\',
  ];
  for (const text of literals) {
    it(`deja literal: ${text}`, () => {
      const markdown = serializeMarkdown([{ kind: 'paragraph', inlines: [seg(text)] }]);
      expect(parseMarkdown(markdown)).toEqual([{ kind: 'paragraph', inlines: [seg(text)] }]);
    });
  }

  it('no ensucia con escapes un texto normal', () => {
    const text = 'Centro [Nombre], 5 * 3 - 2, a_b (C/ Mayor, 1).';
    expect(serializeMarkdown([{ kind: 'paragraph', inlines: [seg(text)] }])).toBe(text);
  });

  it('combina y solapa negrita, cursiva y enlaces', () => {
    const b = { bold: true };
    const i = { italic: true };
    const href = 'https://x.es';
    const cases: MarkdownInline[][] = [
      [seg('a', { ...b, ...i })],
      [seg('a', { ...b, ...i }), seg(' b', b)],
      [seg('a', { ...b, ...i }), seg(' b', i)],
      [seg('a ', b), seg('b', { ...b, ...i })],
      [seg('a ', i), seg('b', { ...b, ...i })],
      [seg('a ', i), seg('b', { ...b, ...i }), seg(' c', i)],
      [seg('ver '), seg('a', { ...b, href }), seg(' b', { href }), seg(' fin')],
    ];
    for (const inlines of cases) {
      const markdown = serializeMarkdown([{ kind: 'paragraph', inlines }]);
      expect(parseMarkdownInline(markdown)).withContext(markdown).toEqual(inlines);
    }
  });

  it('separa marcas pegadas y saca los espacios de la negrita', () => {
    const glued = serializeMarkdown([{ kind: 'paragraph', inlines: [seg('a', { bold: true }), seg('b', { italic: true })] }]);
    expect(roundTrip(glued)).toBe(glued);
    expect(parseMarkdownInline(glued).filter((s) => s.bold).map((s) => s.text)).toEqual(['a']);
    expect(serializeMarkdown([{ kind: 'paragraph', inlines: [seg('hola ', { bold: true }), seg('x')] }])).toBe('**hola** x');
  });
});

describe('normalizeHref', () => {
  it('completa webs y correos, y rechaza lo demás', () => {
    expect(normalizeHref('clinica.es')).toBe('https://clinica.es');
    expect(normalizeHref('a@clinica.es')).toBe('mailto:a@clinica.es');
    expect(normalizeHref('javascript:alert(1)')).toBeNull();
    expect(normalizeHref('hola')).toBeNull();
  });
});

describe('MarkdownView', () => {
  it('no añade espacios entre tramos', () => {
    const fixture = TestBed.createComponent(MarkdownView);
    fixture.componentRef.setInput('text', 'Una **nota**. Y [web](https://x.es), fin');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('p').textContent).toBe('Una nota. Y web, fin');
  });
});

@Component({
  imports: [ReactiveFormsModule, RichTextEditor],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<app-rich-text-editor label="Texto" [formControl]="control" />`,
})
class Host {
  readonly control = new FormControl('Hola mundo', { nonNullable: true });
}

describe('RichTextEditor', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [Host, TranslocoTestingModule.forRoot({ langs: { es: {} }, translocoConfig: { availableLangs: ['es'], defaultLang: 'es' } })],
    });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const editor = (root.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;
    const press = (key: string) => {
      root.querySelector<HTMLButtonElement>(`button[title$="rich_text.${key}"]`)!.click();
      fixture.detectChanges();
    };
    return { control: fixture.componentInstance.control, editor, press };
  }

  it('los botones cambian el formato y el valor sale en markdown', () => {
    const { control, editor, press } = setup();
    expect(control.dirty).toBeFalse();
    editor.commands.setTextSelection({ from: 1, to: 5 });
    press('bold');
    expect(control.value).toBe('**Hola** mundo');
    expect(control.dirty).toBeTrue();
    press('bullet_list');
    expect(control.value).toBe('- **Hola** mundo');
    press('undo');
    press('undo');
    expect(control.value).toBe('Hola mundo');
  });

  it('deshacer no borra el documento cargado', () => {
    const { control, editor } = setup();
    expect(editor.can().undo()).toBeFalse();
    control.setValue('Otro');
    expect(editor.can().undo()).toBeFalse();
    expect(editor.getText()).toBe('Otro');
  });
});
