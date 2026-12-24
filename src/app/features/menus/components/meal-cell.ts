import { Component, computed, effect, ElementRef, input, output, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { TuiButton, TuiTextfield } from '@taiga-ui/core';
import { TuiBadge, TuiTextarea } from '@taiga-ui/kit';
import { Meal } from '../../../core/api/models/meal.model';
import { NutrientMap } from '../../../core/api/models/food.model';

/**
 * Una celda de comida de la rejilla semanal: muestra la comida, la edita en
 * línea, o ofrece añadirla si el hueco está libre.
 *
 * Existe porque este bloque estaba copiado seis veces (menús escritorio y
 * móvil × comida y cena, más plantillas × comida y cena), y el editor de
 * alimentos tiene que aterrizar en un solo sitio.
 *
 * Es presentacional: el estado de edición vive en la página, que es la que
 * mantiene el invariante de "solo una celda en edición a la vez".
 */
@Component({
  selector: 'app-meal-cell',
  standalone: true,
  imports: [DecimalPipe, NgTemplateOutlet, FormsModule, TranslocoDirective, TuiButton, TuiBadge, TuiTextfield, TuiTextarea],
  templateUrl: './meal-cell.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './meal-cell.scss',
})
export class MealCell {
  /** `undefined` = hueco libre. `MealTemplate` encaja igual: misma forma. */
  meal = input<Meal | undefined>();
  canManage = input(false);
  editing = input(false);
  saving = input(false);
  /** Texto en edición. Lo posee la página, para que Escape pueda descartarlo. */
  draft = input('');
  /** `diet_detail` en menús, `template_detail` en plantillas. */
  i18nPrefix = input.required<string>();
  /**
   * Qué formulario abre el botón de añadir, para la mascota.
   *
   * Va por `input` y no fijo porque la misma celda sirve para el menú de un
   * paciente y para una plantilla del centro, y son formularios distintos.
   */
  openId = input<string | null>(null);
  /** Calorías de la comida, si hay datos nutricionales. */
  kcal = input<number | null>(null);
  /**
   * Nutrientes de la comida, del endpoint de nutrición. Se pintan también en la
   * vista de solo lectura: el paciente ve el reparto, no sólo las calorías.
   */
  nutrients = input<NutrientMap | null>(null);

  readonly macros = computed(() => {
    const nutrients = this.nutrients();
    if (!nutrients) return null;
    const protein = nutrients['PROT'];
    const fat = nutrients['FAT'];
    // El catálogo BEDCA usa `CHO`; el backend de nutrientes puede usar `CHOCDF`.
    const carbs = nutrients['CHO'] ?? nutrients['CHOCDF'];
    if (protein === undefined && fat === undefined && carbs === undefined) return null;
    return { protein: protein ?? 0, fat: fat ?? 0, carbs: carbs ?? 0 };
  });

  draftChange = output<string>();
  add = output<void>();
  edit = output<void>();
  /** Abre el diálogo de comida (receta, raciones y texto libre). */
  openForm = output<void>();
  /** Abre la receta asignada con las raciones pautadas. */
  openRecipe = output<void>();
  remove = output<void>();
  save = output<void>();
  /** No se llama `cancel` a secas: choca con el evento nativo del DOM. */
  cancelEdit = output<void>();

  /** Textarea en edición: se enfoca al abrirla, para escribir sin un clic extra. */
  private readonly textareaRef = viewChild<ElementRef<HTMLTextAreaElement>>('mealTextarea');

  constructor() {
    effect(() => {
      const el = this.textareaRef()?.nativeElement;
      if (el && this.editing()) {
        el.focus();
      }
    });
  }

  readonly canSave = computed(() => !this.saving() && this.draft().trim().length > 0);

  /** ¿La comida tiene una receta asignada? */
  readonly hasRecipe = computed(() => !!this.meal()?.recipeId);

  /** ¿El borrador difiere del texto original? Evita un PATCH al salir sin cambios. */
  private readonly hasChanges = computed(() =>
    this.draft().trim() !== (this.meal()?.description ?? '').trim()
  );

  /**
   * Al perder el foco (hacer clic fuera del cuadro): guarda si hay cambios
   * válidos; si no hay nada que guardar, cierra el editor sin tocar el servidor.
   */
  onBlur(): void {
    if (this.saving()) return;
    if (this.canSave() && this.hasChanges()) {
      this.save.emit();
    } else {
      this.cancelEdit.emit();
    }
  }

  /**
   * Enter guarda; Shift+Enter deja escribir un salto de línea, que es lo que se
   * espera en un textarea.
   */
  onEnter(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;
    if (keyboardEvent.shiftKey) return;
    keyboardEvent.preventDefault();
    if (this.canSave()) this.save.emit();
  }
}
