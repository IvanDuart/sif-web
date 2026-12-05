import { TestBed } from '@angular/core/testing';

import { ListSkeleton } from './list-skeleton';

describe('ListSkeleton', () => {
  function render(inputs: Record<string, unknown>): HTMLElement {
    const fixture = TestBed.createComponent(ListSkeleton);
    for (const [key, value] of Object.entries(inputs)) fixture.componentRef.setInput(key, value);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('pinta tantas filas como se le piden', () => {
    const el = render({ count: 3 });
    expect(el.querySelectorAll('.data-card > div').length).toBe(3);
  });

  it('la rejilla de tarjetas tiene una tarjeta por elemento', () => {
    const el = render({ variant: 'cards', count: 4 });
    expect(el.querySelectorAll('.grid > div').length).toBe(4);
  });

  it('no lo anuncia el lector de pantalla: quien lo usa pone el estado', () => {
    expect(render({}).getAttribute('aria-hidden')).toBe('true');
  });
});
