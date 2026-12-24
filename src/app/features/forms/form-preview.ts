import { Component, input, ChangeDetectionStrategy } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import {
  FormQuestion,
  FormSchema,
  isChoiceType,
} from '../../core/api/models/form.model';

/**
 * Vista previa de un formulario **tal y como lo verá el paciente**.
 *
 * Es un render estático (sin controles): sirve para revisar el cuestionario en
 * el constructor, no para contestarlo desde la web.
 */
@Component({
  selector: 'app-form-preview',
  standalone: true,
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './form-preview.html',
})
export class FormPreview {
  schema = input.required<FormSchema>();
  title = input<string | null>(null);
  description = input<string | null>(null);

  isChoice(question: FormQuestion): boolean {
    return isChoiceType(question.type);
  }

  scaleValues(question: FormQuestion): number[] {
    const min = question.min;
    const max = question.max;
    if (typeof min !== 'number' || typeof max !== 'number') return [];
    if (!Number.isInteger(min) || !Number.isInteger(max) || min >= max || max - min > 20) return [];
    return Array.from({ length: max - min + 1 }, (_, index) => min + index);
  }

  isRequired(question: FormQuestion): boolean {
    return question.required === true;
  }
}
