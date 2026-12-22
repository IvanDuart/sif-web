import { AfterViewInit, DestroyRef, Directive, ElementRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgControl, Validators } from '@angular/forms';

let nextId = 0;

/**
 * Une un `<tui-error formControlName="x">` con su campo: el campo pasa a
 * describirse por el mensaje (`aria-describedby`), anuncia si es inválido
 * (`aria-invalid`) y si es obligatorio (`aria-required`, que además pinta el
 * asterisco de la etiqueta vía `styles.less`). Taiga anuncia el error
 * (`aria-live`), pero no lo enlaza con el campo (WCAG 1.3.1, 3.3.1, 3.3.2).
 */
// Se engancha a todos los `tui-error` de formulario sin tocar cada plantilla.
// eslint-disable-next-line @angular-eslint/directive-selector
@Directive({ selector: 'tui-error[formControlName]' })
export class FieldErrorLink implements AfterViewInit {
  private readonly el: HTMLElement = inject(ElementRef).nativeElement;
  private readonly ngControl = inject(NgControl, { self: true });
  private readonly destroyRef = inject(DestroyRef);

  ngAfterViewInit(): void {
    const control = this.ngControl.control;
    const field = this.findField();
    if (!control || !field) return;

    if (!this.el.id) this.el.id = `field-error-${++nextId}`;
    const described = new Set((field.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean));
    described.add(this.el.id);
    field.setAttribute('aria-describedby', [...described].join(' '));

    const sync = () => {
      if (control.hasValidator(Validators.required)) field.setAttribute('aria-required', 'true');
      else field.removeAttribute('aria-required');
      if (control.invalid && (control.touched || control.dirty)) field.setAttribute('aria-invalid', 'true');
      else field.removeAttribute('aria-invalid');
    };
    sync();
    control.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sync);
  }

  /** El control nativo con el mismo `formControlName` en el mismo grupo. */
  private findField(): HTMLElement | null {
    const name = this.el.getAttribute('formcontrolname');
    if (!name) return null;
    const scope = this.el.closest('[formgroupname], [formarrayname], form') ?? this.el.parentElement;
    const candidates = scope?.querySelectorAll<HTMLElement>(`[formcontrolname="${CSS.escape(name)}"]`) ?? [];
    for (const candidate of Array.from(candidates)) {
      if (candidate === this.el || candidate.tagName === 'TUI-ERROR') continue;
      if (candidate.matches('input, textarea, select')) return candidate;
      const inner = candidate.querySelector<HTMLElement>('input, textarea, select');
      if (inner) return inner;
    }
    return null;
  }
}
