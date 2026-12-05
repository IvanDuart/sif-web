import {
  METRIC_SERIES,
  buildBarChartConfig,
  buildChartConfig,
  hexToRgba,
  timeTickLabel,
  timeTickStep,
} from './chart-config';

/**
 * La gráfica de asistencia superpone una línea de objetivo sobre la serie.
 * El detalle frágil es que esa línea de referencia NO se rellene, vaya
 * discontinua y no dibuje puntos; si se rompe, el objetivo tapa la serie.
 */
describe('chart-config', () => {
  it('hexToRgba convierte un hex de marca con alfa', () => {
    expect(hexToRgba('#2F5D4F', 0.28)).toBe('rgba(47, 93, 79, 0.28)');
  });

  describe('buildBarChartConfig', () => {
    it('marca la última barra con el color sólido y el resto translúcidas', () => {
      const config = buildBarChartConfig(['ene', 'feb', 'mar'], {
        label: 'Facturación',
        data: [100, 200, 300],
        color: '#2F5D4F',
        highlightLast: true,
      });

      expect(config.type).toBe('bar');
      expect(config.data.labels).toEqual(['ene', 'feb', 'mar']);
      const backgrounds = config.data.datasets[0].backgroundColor as string[];
      expect(backgrounds.length).toBe(3);
      expect(backgrounds[0]).toBe('rgba(47, 93, 79, 0.28)');
      expect(backgrounds[2]).toBe('#2F5D4F');
      expect(config.data.datasets[0].data).toEqual([100, 200, 300]);
    });
  });

  describe('buildChartConfig', () => {
    it('respeta borderDash, pointRadius y fill de una línea de objetivo', () => {
      const config = buildChartConfig(['ene', 'feb'], [
        {
          label: 'Asistencia',
          data: [88, 90],
          borderColor: '#2F5D4F',
          backgroundColor: '#2F5D4F',
        },
        {
          label: 'Objetivo',
          data: [90, 90],
          borderColor: '#B5892C',
          backgroundColor: '#B5892C',
          fill: false,
          borderDash: [6, 4],
          pointRadius: 0,
        },
      ]);

      expect(config.type).toBe('line');
      const target = config.data.datasets[1];
      expect(target.fill).toBe(false);
      expect(target.borderDash).toEqual([6, 4]);
      expect(target.pointRadius).toBe(0);
      // La serie principal sí dibuja puntos.
      expect(config.data.datasets[0].pointRadius).toBe(4);
    });
  });

  describe('eje temporal', () => {
    const day = 24 * 60 * 60 * 1000;

    it('coloca cada punto en su instante, no en una etiqueta', () => {
      const t0 = Date.UTC(2026, 10, 25, 9);
      const config = buildChartConfig([], [{ label: 'Peso', data: [90, 89], borderColor: '#000', backgroundColor: '#000' }], undefined, {
        timestamps: [t0, t0 + 3 * 60 * 60 * 1000],
      });
      expect(config.data.labels).toEqual([]);
      expect(config.data.datasets[0].data).toEqual([
        { x: t0, y: 90 },
        { x: t0 + 3 * 60 * 60 * 1000, y: 89 },
      ] as never);
      expect((config.options!.scales!['x'] as { type?: string }).type).toBe('linear');
    });

    it('nunca pone dos marcas el mismo día', () => {
      const t0 = Date.UTC(2026, 10, 25);
      expect(timeTickStep([t0, t0 + 2 * 60 * 60 * 1000])).toBe(day);
      expect(timeTickStep([t0, t0 + 60 * day])).toBe(10 * day);
    });

    it('la marca lleva el año sólo si no es el actual', () => {
      const now = new Date(2026, 11, 5);
      expect(timeTickLabel(new Date(2026, 10, 25).getTime(), now)).not.toMatch(/26$/);
      expect(timeTickLabel(new Date(2025, 10, 25).getTime(), now)).toMatch(/25/);
    });
  });
  describe('METRIC_SERIES', () => {
    const root = document.documentElement;
    afterEach(() => {
      root.style.removeProperty('--chart-7');
      root.style.removeProperty('--brand-primary');
    });

    it('lee el color de cada serie del token en el momento de usarlo', () => {
      const bmi = METRIC_SERIES.find((s) => s.field === 'bmi')!;
      root.style.setProperty('--chart-7', '#123456');
      expect(bmi.color).toBe('#123456');
      root.style.setProperty('--chart-7', '#abcdef');
      expect(bmi.color).toBe('#abcdef');
    });

    it('el peso sigue el color del centro', () => {
      root.style.setProperty('--brand-primary', '#FA6400');
      expect(METRIC_SERIES[0].color).toBe('#fa6400');
    });

    it('no repite color entre series', () => {
      const colors = METRIC_SERIES.slice(1).map((s) => s.color);
      expect(new Set(colors).size).toBe(colors.length);
    });
  });
});
