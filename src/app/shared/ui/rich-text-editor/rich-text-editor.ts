import {
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  OnDestroy,
  signal,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import { ControlValueAccessor, FormsModule, NG_VALUE_ACCESSOR } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiChevron, TuiDataListWrapper, TuiSelect } from '@taiga-ui/kit';
import { Editor } from '@tiptap/core';
import { Heading } from '@tiptap/extension-heading';
import { ListItem } from '@tiptap/extension-list';
import { StarterKit } from '@tiptap/starter-kit';

import { safeHref } from '../markdown-view/markdown.parse';
import { docToMarkdown, HEADING_LEVELS, markdownToDoc } from './markdown-doc';

type HeadingLevel = (typeof HEADING_LEVELS)[number];

interface ToolbarState {
  /** Nivel de encabezado; 0 es texto normal. */
  style: number;
  bold: boolean;
  italic: boolean;
  bulletList: boolean;
  orderedList: boolean;
  quote: boolean;
  link: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

interface ToolbarItem {
  key: string;
  icon: string;
  /** Sin `state` es una acción suelta, no un conmutador. */
  state?: keyof ToolbarState;
  run: (editor: Editor) => void;
}

/**
 * Editor de texto con formato, con barra de herramientas al estilo de un
 * procesador de textos. Su valor (como control de formulario) es markdown.
 *
 * Solo ofrece el formato que `markdown.parse.ts` sabe pintar: por eso no hay
 * subrayado, colores ni listas anidadas, que se perderían al guardar.
 */
@Component({
  selector: 'app-rich-text-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
  imports: [
    FormsModule,
    TranslocoDirective,
    TuiButton,
    TuiChevron,
    TuiDataListWrapper,
    TuiInput,
    TuiLabel,
    TuiSelect,
    TuiTextfield,
  ],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: RichTextEditor, multi: true }],
  templateUrl: './rich-text-editor.html',
  styleUrls: ['../markdown-view/markdown-body.css', './rich-text-editor.css'],
})
export class RichTextEditor implements ControlValueAccessor, OnDestroy {
  /** Nombre accesible del área de texto. */
  readonly label = input.required<string>();
  readonly placeholder = input('');
  readonly invalid = input(false);

  private readonly transloco = inject(TranslocoService);
  private readonly surface = viewChild<ElementRef<HTMLElement>>('surface');

  protected readonly styles = [0, ...HEADING_LEVELS];
  protected readonly styleName = (style: number): string => this.transloco.translate(`rich_text.style_${style}`);

  protected readonly groups: ToolbarItem[][] = [
    [
      { key: 'bold', icon: 'fa-bold', state: 'bold', run: (e) => e.chain().focus().toggleBold().run() },
      { key: 'italic', icon: 'fa-italic', state: 'italic', run: (e) => e.chain().focus().toggleItalic().run() },
      { key: 'link', icon: 'fa-link', state: 'link', run: () => this.toggleLinkForm() },
    ],
    [
      { key: 'bullet_list', icon: 'fa-list-ul', state: 'bulletList', run: (e) => e.chain().focus().toggleBulletList().run() },
      { key: 'ordered_list', icon: 'fa-list-ol', state: 'orderedList', run: (e) => e.chain().focus().toggleOrderedList().run() },
      { key: 'quote', icon: 'fa-quote-left', state: 'quote', run: (e) => e.chain().focus().toggleBlockquote().run() },
      { key: 'rule', icon: 'fa-minus', run: (e) => e.chain().focus().setHorizontalRule().run() },
    ],
    [{ key: 'clear', icon: 'fa-text-slash', run: (e) => e.chain().focus().unsetAllMarks().clearNodes().run() }],
  ];

  protected readonly disabled = signal(false);
  protected readonly empty = signal(true);
  protected readonly linkOpen = signal(false);
  protected readonly linkUrl = signal('');
  protected readonly linkInvalid = signal(false);

  private onChange: (value: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  // Se crea suelto y se cuelga de la vista después: el formulario escribe el
  // valor inicial antes de que exista la plantilla.
  protected readonly editor = new Editor({
    element: document.createElement('div'),
    extensions: [
      StarterKit.configure({
        heading: false,
        listItem: false,
        strike: false,
        underline: false,
        link: {
          openOnClick: false,
          defaultProtocol: 'https',
          isAllowedUri: (url, ctx) => ctx.defaultValidate(url) && (!/^[a-z][a-z\d+.-]*:/i.test(url) || !!safeHref(url)),
        },
      }),
      Heading.extend({ content: 'text*' }).configure({ levels: [...HEADING_LEVELS] }),
      ListItem.extend({ content: 'paragraph' }),
    ],
    editorProps: { attributes: { class: 'markdown-body rich-text-content', role: 'textbox', 'aria-multiline': 'true' } },
    onTransaction: () => this.refresh(),
    onUpdate: ({ editor }) => this.onChange(docToMarkdown(editor.getJSON())),
    onBlur: () => this.onTouched(),
  });

  protected readonly state = signal<ToolbarState>(this.readState());

  constructor() {
    // En un efecto, y no una sola vez: `*transloco` crea la vista cuando hay traducciones y puede
    // recrearla después; el área de texto se vuelve a colgar.
    effect(() => this.surface()?.nativeElement.append(this.editor.view.dom));
    effect(() => {
      const dom = this.editor.view.dom;
      dom.setAttribute('aria-label', this.label());
      dom.setAttribute('aria-invalid', String(this.invalid()));
    });
  }

  ngOnDestroy(): void {
    this.editor.destroy();
  }

  writeValue(value: string | null): void {
    // Fuera del historial: «Deshacer» no debe vaciar el documento recién cargado.
    this.editor
      .chain()
      .setMeta('addToHistory', false)
      .setContent(markdownToDoc(value), { emitUpdate: false })
      .run();
    this.refresh();
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
    this.editor.setEditable(!disabled, false);
  }

  protected setStyle(style: number): void {
    const chain = this.editor.chain().focus();
    if (style === 0) chain.setParagraph().run();
    // Un encabezado no puede vivir dentro de una lista o una cita: antes se sale de ellas.
    else chain.clearNodes().setHeading({ level: style as HeadingLevel }).run();
  }

  protected toggleLinkForm(): void {
    if (this.linkOpen()) {
      this.closeLinkForm();
      return;
    }
    this.linkUrl.set((this.editor.getAttributes('link')['href'] as string | undefined) ?? '');
    this.linkInvalid.set(false);
    this.linkOpen.set(true);
    setTimeout(() => document.getElementById('rich-text-link')?.focus());
  }

  protected closeLinkForm(): void {
    this.linkOpen.set(false);
    this.editor.commands.focus();
  }

  protected applyLink(event?: Event): void {
    // Intro en este campo no debe enviar el formulario que contiene el editor.
    event?.preventDefault();
    const href = normalizeHref(this.linkUrl());
    if (!href) {
      this.linkInvalid.set(true);
      return;
    }

    const chain = this.editor.chain().focus().extendMarkRange('link');
    if (this.editor.state.selection.empty && !this.editor.isActive('link')) {
      chain
        .insertContent({ type: 'text', text: this.linkUrl().trim(), marks: [{ type: 'link', attrs: { href } }] })
        .run();
    } else {
      chain.setLink({ href }).run();
    }
    this.linkOpen.set(false);
  }

  protected removeLink(): void {
    this.editor.chain().focus().extendMarkRange('link').unsetLink().run();
    this.linkOpen.set(false);
  }

  private refresh(): void {
    this.empty.set(this.editor.isEmpty);
    this.state.set(this.readState());
  }

  private readState(): ToolbarState {
    const editor = this.editor;
    return {
      style: HEADING_LEVELS.find((level) => editor.isActive('heading', { level })) ?? 0,
      bold: editor.isActive('bold'),
      italic: editor.isActive('italic'),
      bulletList: editor.isActive('bulletList'),
      orderedList: editor.isActive('orderedList'),
      quote: editor.isActive('blockquote'),
      link: editor.isActive('link'),
      canUndo: editor.can().undo(),
      canRedo: editor.can().redo(),
    };
  }
}

/** Completa lo que la gente escribe de verdad: `clinica.es` o `hola@clinica.es`. */
export function normalizeHref(value: string): string | null {
  const text = value.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(text)) return `mailto:${text}`;
  const href = safeHref(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`);
  if (!href || href.startsWith('mailto:')) return href;
  try {
    return new URL(href).hostname.includes('.') ? href : null;
  } catch {
    return null;
  }
}
