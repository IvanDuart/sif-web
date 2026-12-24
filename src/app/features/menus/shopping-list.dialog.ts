import { Component, ViewEncapsulation, inject, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiButton, TuiDialogContext, TuiDropdown, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiChevron, TuiDataListWrapper, TuiSelect } from '@taiga-ui/kit';
import { TuiTable } from '@taiga-ui/addon-table';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ShoppingListDto, ShoppingListItemDto } from '../../core/api/models/shopping-list.model';
import { NotificationService } from '../../core/ui/notification.service';

export interface ShoppingListDialogInput {
  shoppingList: ShoppingListDto;
}

const SUPERMARKET_LABELS: Record<string, string> = {
  MERCADONA: 'Mercadona',
  CARREFOUR: 'Carrefour',
  LIDL: 'Lidl',
  ALCAMPO: 'Alcampo',
  DIA: 'Dia',
  EL_CORTE_INGLES: 'El Corte Inglés',
  ALDI: 'Aldi',
  EROSKI: 'Eroski',
  CONSUM: 'Consum',
  HIPERCOR: 'Hipercor',
  MASYMAS: 'Mas y Mas',
};

@Component({
  selector: 'app-shopping-list-dialog',
  standalone: true,
  imports: [
    FormsModule,
    TuiButton,
    TuiTable,
    TranslocoPipe,
    TuiTextfield,
    TuiInput,
    TuiLabel,
    TuiSelect,
    TuiChevron,
    TuiDropdown,
    TuiDataListWrapper,
  ],
  templateUrl: './shopping-list.dialog.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    tui-dialog:has(app-shopping-list-dialog) {
      width: 90vw !important;
      max-width: 1100px !important;
    }
  `],
})
export class ShoppingListDialog {
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  readonly context = injectContext<TuiDialogContext<void, ShoppingListDialogInput>>();

  items: ShoppingListItemDto[] = this.context.data.shoppingList.items.map(i => ({ ...i }));
  supermarket = this.context.data.shoppingList.supermarket;

  /** Códigos que entiende el backend; la etiqueta visible sale de i18n. */
  readonly units = ['', 'kg', 'g', 'l', 'ml', 'unidad', 'pack', 'caja', 'lata', 'botella'];

  readonly unitStringify = (unit: string): string =>
    unit ? this.transloco.translate(`shopping_list.unit_options.${unit}`) : '—';

  /** Sin cabecera visible por celda, cada campo dice qué es y de qué fila. */
  rowLabel(fieldKey: string, index: number): string {
    return this.transloco.translate('shopping_list.row_field', {
      field: this.transloco.translate(fieldKey),
      n: index + 1,
    });
  }

  supermarketLabel(): string {
    return SUPERMARKET_LABELS[this.supermarket] || this.supermarket;
  }

  get totalPrice(): number {
    return this.items.reduce((s, i) => s + (i.estimatedPrice || 0), 0);
  }

  close(): void {
    this.context.$implicit.complete();
  }

  addItem(): void {
    this.items.push({
      id: crypto.randomUUID(),
      name: '',
      quantity: 1,
      unit: 'unidad',
      category: '',
      estimatedPrice: 0,
      checked: false,
      notes: '',
      sortOrder: this.items.length,
    });
  }

  deleteItem(index: number): void {
    const [removed] = this.items.splice(index, 1);

    // Deshacer reinserta el producto en su índice original (Guía §6).
    this.notify.undo(
      this.transloco.translate('common.item_removed'),
      () => this.items.splice(index, 0, removed),
      this.transloco.translate('common.undo'),
    );
  }

  copyToClipboard(): void {
    const grouped = new Map<string, ShoppingListItemDto[]>();
    for (const item of this.items) {
      const cat = item.category || 'Otros';
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat)!.push(item);
    }

    let text = `Lista de la Compra - ${this.supermarketLabel()}\n`;
    text += `Total estimado: ${this.totalPrice.toFixed(2)} €\n\n`;

    for (const [category, items] of grouped) {
      text += `[${category}]\n`;
      for (const item of items) {
        const qty = item.quantity ? `${item.quantity}${item.unit ? ' ' + item.unit : ''}` : '';
        const price = item.estimatedPrice ? ` - ${item.estimatedPrice.toFixed(2)} €` : '';
        const notes = item.notes ? ` (${item.notes})` : '';
        text += `- ${item.name}: ${qty}${notes}${price}\n`;
      }
      text += '\n';
    }

    navigator.clipboard.writeText(text).then(() => {
      this.notify.success('Lista copiada al portapapeles');
    }).catch(() => {
      this.notify.error('No se pudo copiar la lista');
    });
  }
}
