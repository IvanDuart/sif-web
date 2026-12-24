import { Component, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiButton, TuiDialogContext, TuiTextfield } from '@taiga-ui/core';
import { TuiTextarea } from '@taiga-ui/kit';
import { TranslocoDirective } from '@jsverse/transloco';

/**
 * Confirmación de «Cancelar cita» con motivo opcional, como en la app. Devuelve
 * el motivo (cadena vacía si no se escribe) o nada si el paciente se arrepiente.
 */
@Component({
  selector: 'app-cancel-appointment-dialog',
  standalone: true,
  imports: [FormsModule, TranslocoDirective, TuiButton, TuiTextfield, TuiTextarea],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="flex flex-col gap-4" *transloco="let t">
      <p class="text-sm text-surface-700 dark:text-surface-300">{{ t('my_appointments.cancel_confirm') }}</p>
      <div>
        <label tuiLabel for="cancelReason" class="mb-2 w-full">
          <span>{{ t('my_appointments.cancel_reason') }}</span>
          <tui-textfield [tuiTextfieldCleaner]="false">
            <textarea
              id="cancelReason"
              tuiTextarea
              [min]="2"
              [max]="5"
              maxlength="500"
              [ngModel]="reason()"
              (ngModelChange)="reason.set($event)"
            ></textarea>
          </tui-textfield>
        </label>
      </div>
      <div class="flex justify-end gap-2 border-t border-line pt-4">
        <button type="button" tuiButton appearance="secondary" (click)="context.$implicit.complete()">
          {{ t('my_appointments.keep') }}
        </button>
        <button type="button" tuiButton appearance="secondary-destructive" (click)="context.completeWith(reason().trim())">
          {{ t('my_appointments.cancel') }}
        </button>
      </div>
    </div>
  `,
})
export class CancelAppointmentDialog {
  readonly context = injectContext<TuiDialogContext<string, void>>();
  readonly reason = signal('');
}
