import { Component, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { EmptyState } from './empty-state';

@Component({
  imports: [EmptyState],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-empty-state compact title="Todo al día" description="No hay citas" actionLabel="Ver agenda" (action)="clicked = true" />
  `,
})
class CompactHost {
  clicked = false;
}

describe('EmptyState', () => {
  it('en compacto el título no es un h2: ya va bajo el de la sección', () => {
    const fixture = TestBed.createComponent(CompactHost);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h2')).toBeNull();
    expect(el.textContent).toContain('Todo al día');
    (el.querySelector('button') as HTMLButtonElement).click();
    expect(fixture.componentInstance.clicked).toBeTrue();
  });

  it('por defecto es el bloque grande con h2', () => {
    const fixture = TestBed.createComponent(EmptyState);
    fixture.componentRef.setInput('title', 'Sin datos');
    fixture.componentRef.setInput('description', 'Nada aún');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('h2')?.textContent).toContain('Sin datos');
  });
});
