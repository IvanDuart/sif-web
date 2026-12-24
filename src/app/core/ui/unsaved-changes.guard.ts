import { inject } from '@angular/core';
import { CanDeactivateFn } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { defaultIfEmpty } from 'rxjs';

import { ConfirmService } from './confirm.service';

/** Página con un formulario que se perdería al salir. */
export interface HasUnsavedChanges {
  hasUnsavedChanges(): boolean;
}

/** Pide confirmación antes de abandonar una página con cambios sin guardar. */
export const unsavedChangesGuard: CanDeactivateFn<HasUnsavedChanges> = (page) => {
  if (!page.hasUnsavedChanges()) return true;

  const transloco = inject(TranslocoService);
  return inject(ConfirmService)
    .confirm({
      label: transloco.translate('unsaved_changes.title'),
      content: transloco.translate('unsaved_changes.content'),
      yes: transloco.translate('unsaved_changes.leave'),
      no: transloco.translate('unsaved_changes.stay'),
    })
    // Cerrar el diálogo con Escape no emite nada: equivale a quedarse.
    .pipe(defaultIfEmpty(false));
};
