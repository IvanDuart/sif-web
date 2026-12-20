import { CANVAS_LIMITS, describeSeries, displayLabels, formatNumber, normalizeCanvas } from './canvas';

describe('normalizeCanvas', () => {
  it('deja pasar el lienzo del contrato tal cual', () => {
    const canvas = normalizeCanvas({
      title: 'Peso de Ana',
      blocks: [
        { type: 'line', size: 'wide', title: 'Peso', unit: 'kg', labels: ['2026-09-01', '2026-10-01'], values: [73, 72.4], data: { tool: 't' } },
        { type: 'kpi', size: 'small', title: 'Ingresos', unit: '€', values: [2400] },
        { type: 'table', size: 'full', columns: ['Mes', 'Ingresos'], rows: [['2026-11', '1100']] },
        { type: 'note', size: 'wide', text: 'Datos hasta hoy.' },
      ],
    });
    expect(canvas?.title).toBe('Peso de Ana');
    expect(canvas?.blocks.map((block) => block.type)).toEqual(['line', 'kpi', 'table', 'note']);
    expect(canvas?.blocks[0].values).toEqual([73, 72.4]);
    expect(canvas?.blocks.every((block) => !block.unavailable && !block.computed)).toBeTrue();
  });

  it('descarta lo que no es un lienzo o no tiene ningún bloque conocido', () => {
    expect(normalizeCanvas(null)).toBeNull();
    expect(normalizeCanvas({ blocks: 'x' })).toBeNull();
    expect(normalizeCanvas({ blocks: [{ type: 'html', text: '<b>' }] })).toBeNull();
  });

  it('un tipo desconocido descarta solo ese bloque', () => {
    const canvas = normalizeCanvas({ blocks: [{ type: 'script' }, { type: 'note', text: 'hola' }] });
    expect(canvas?.blocks.length).toBe(1);
  });

  it('sin tamaño, el de cada tipo', () => {
    const canvas = normalizeCanvas({
      blocks: [{ type: 'kpi', values: [1] }, { type: 'table', rows: [['a']] }, { type: 'bars', values: [1] }],
    });
    expect(canvas?.blocks.map((block) => block.size)).toEqual(['small', 'full', 'wide']);
  });

  it('los huecos siguen siendo huecos y lo que no es número también', () => {
    const [block] = normalizeCanvas({ blocks: [{ type: 'line', values: [1, null, 'x', 3] }] })!.blocks;
    expect(block.values).toEqual([1, null, null, 3]);
  });

  it('un bloque sin nada que pintar es un bloque sin datos', () => {
    const blocks = normalizeCanvas({
      blocks: [
        { type: 'bars', title: 'Adherencia', unavailable: true },
        { type: 'line', values: [] },
        { type: 'table', rows: [] },
      ],
    })!.blocks;
    expect(blocks.every((block) => block.unavailable)).toBeTrue();
  });

  it('nunca lleva a la vez calculado y sin datos', () => {
    const [block] = normalizeCanvas({ blocks: [{ type: 'kpi', computed: true, unavailable: true }] })!.blocks;
    expect(block.unavailable).toBeTrue();
    expect(block.computed).toBeFalse();
  });

  it('recorta a los topes: bloques, puntos (se quedan los últimos) y filas', () => {
    const many = Array.from({ length: 12 }, () => ({ type: 'note', text: 'x' }));
    expect(normalizeCanvas({ blocks: many })!.blocks.length).toBe(CANVAS_LIMITS.blocks);

    const values = Array.from({ length: 450 }, (_, i) => i);
    const [line] = normalizeCanvas({ blocks: [{ type: 'line', values }] })!.blocks;
    expect(line.values.length).toBe(CANVAS_LIMITS.points);
    expect(line.values[line.values.length - 1]).toBe(449);

    const rows = Array.from({ length: 70 }, () => ['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    const [table] = normalizeCanvas({ blocks: [{ type: 'table', rows }] })!.blocks;
    expect(table.rows.length).toBe(CANVAS_LIMITS.rows);
    expect(table.rows[0].length).toBe(CANVAS_LIMITS.columns);
  });
});

describe('etiquetas y números del lienzo', () => {
  it('las fechas ISO se escriben como fechas, con el año solo si la serie cruza de año', () => {
    expect(displayLabels(['2026-09-01', '2026-10-01'], 'es-ES')).toEqual(['1 sept', '1 oct']);
    expect(displayLabels(['2025-12-01', '2026-01-01'], 'es-ES')[1]).toContain('26');
  });

  it('los meses YYYY-MM, como mes; lo demás, tal cual', () => {
    expect(displayLabels(['2026-11'], 'es-ES')[0]).toContain('nov');
    expect(displayLabels(['Desayuno', 'Cena'], 'es-ES')).toEqual(['Desayuno', 'Cena']);
  });

  it('los números en el idioma de la persona, y un hueco como raya', () => {
    expect(formatNumber(72.45, 'es-ES')).toBe('72,45');
    expect(formatNumber(2400, 'es-ES')).toBe('2400');
    expect(formatNumber(null, 'es-ES')).toBe('—');
  });

  it('la gráfica se describe en texto para un lector de pantalla', () => {
    const [block] = normalizeCanvas({ blocks: [{ type: 'line', title: 'Peso', unit: 'kg', labels: ['A', 'B'], values: [70, null] }] })!.blocks;
    expect(describeSeries(block, 'es-ES')).toBe('Peso; A: 70 kg');
  });
});
