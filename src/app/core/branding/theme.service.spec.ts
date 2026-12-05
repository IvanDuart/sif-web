import { TestBed } from '@angular/core/testing';

import { ThemeService } from './theme.service';

/** Contraste WCAG entre dos #rrggbb, para comprobar el resultado. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c: number) => {
      c /= 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  };
  const [la, lb] = [lum(a), lum(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

describe('ThemeService · relleno de acento', () => {
  let service: ThemeService;

  beforeEach(() => {
    service = TestBed.inject(ThemeService);
  });

  afterEach(() => {
    const root = document.documentElement.style;
    for (const name of ['--brand-primary', '--p-primary-contrast-color', '--accent-fill', '--accent-text-light', '--accent-text-dark']) {
      root.removeProperty(name);
    }
  });

  it('conserva la marca si el blanco ya alcanza AA', () => {
    expect(service.accentFill('#2f5d4f')).toBe('#2f5d4f');
  });

  it('oscurece un acento claro hasta 4.5:1 con blanco', () => {
    const fill = service.accentFill('#fa6400');
    expect(fill).not.toBe('#fa6400');
    expect(contrast(fill, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });

  it('setPrimary publica el relleno sin tocar la marca', () => {
    service.setPrimary('#fa6400');
    const root = document.documentElement.style;
    expect(root.getPropertyValue('--brand-primary')).toBe('#fa6400');
    expect(contrast(root.getPropertyValue('--accent-fill'), '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});
