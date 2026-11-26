import { parseMarkdownInline } from './markdown.parse';

describe('parseMarkdownInline', () => {
  const bold = (text: string) => parseMarkdownInline(text).filter((s) => s.bold).map((s) => s.text);
  const italic = (text: string) => parseMarkdownInline(text).filter((s) => s.italic).map((s) => s.text);

  it('pone negrita con asteriscos y con guiones bajos separados', () => {
    expect(bold('Esto es **importante** y __esto__ también')).toEqual(['importante', 'esto']);
  });

  // Regresión: `__` dentro de una palabra se convertía en negrita.
  it('no aplica énfasis con guiones bajos dentro de una palabra', () => {
    const text = 'El campo nombre__del__paciente y snake_case_largo';
    expect(bold(text)).toEqual([]);
    expect(italic(text)).toEqual([]);
    expect(parseMarkdownInline(text).map((s) => s.text).join('')).toBe(text);
  });

  it('mantiene cursiva, código y enlaces', () => {
    const segments = parseMarkdownInline('_hola_ *adiós* `x_y` [web](https://ejemplo.es)');
    expect(segments.filter((s) => s.italic).map((s) => s.text)).toEqual(['hola', 'adiós']);
    expect(segments.find((s) => s.code)?.text).toBe('x_y');
    expect(segments.find((s) => s.href)?.href).toBe('https://ejemplo.es');
  });
});
