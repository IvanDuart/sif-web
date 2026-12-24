import { Component, inject, OnInit, signal, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiDialogContext, TuiButton, TuiInput, TuiTextfield, TuiLabel, TuiDropdown, TuiFilterByInputPipe } from '@taiga-ui/core';
import { TuiComboBox, TuiDataListWrapper, TuiChevron, TuiSwitch } from '@taiga-ui/kit';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { MenuTemplateService } from '../../core/api/services/menu-template.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { ModalService } from '../../core/ui';
import { MenuTemplate } from '../../core/api/models/menu-template.model';
import { Menu } from '../../core/api/models/menu.model';
import { TemplatePreviewDialog, TemplatePreviewDialogInput } from '../templates/template-preview.dialog';
import { formAccess } from '../assistant/mascot/fill/descriptor';
import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import { menuTemplateSurface } from '../assistant/mascot/fill/surfaces/menu-template.surface';

@Component({
  selector: 'app-assign-menu-template',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, TuiButton, TuiInput, TuiTextfield, TuiLabel, TuiDropdown, TuiFilterByInputPipe, TuiComboBox, TuiDataListWrapper, TuiChevron, TuiSwitch, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './assign-menu-template.dialog.html'
})
export class AssignMenuTemplateDialog implements OnInit {

  constructor() {
    // Mientras el diálogo esté abierto, la mascota puede rellenarlo.
    inject(MascotFillService).register(menuTemplateSurface({ templates: () => this.templates().map((t) => ({ label: t.name, value: t.id })) }), formAccess(this.form));
  }
  private readonly fb = inject(FormBuilder);
  private readonly templateService = inject(MenuTemplateService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly modal = inject(ModalService);
  private readonly transloco = inject(TranslocoService);

  readonly context = injectContext<TuiDialogContext<Menu, { userId: string }>>();
  ref = { close: () => this.context.$implicit.complete() };

  templates = signal<MenuTemplate[]>([]);
  loadingTemplates = signal(false);
  saving = signal(false);

  templateLabels = computed(() => this.templates().map(t => t.name));
  templateStringify = (value: string): string => value;

  /** Nombre elegido en el combo: el control sólo guarda el nombre, no el id. */
  private selectedName = signal<string | null>(null);
  selectedTemplate = computed(() => {
    const name = this.selectedName();
    return name ? this.templates().find(t => t.name === name) ?? null : null;
  });

  form = this.fb.group({
    templateId: ['', Validators.required],
    name: ['', Validators.required],
    isActive: [true],
  });

  ngOnInit() {
    this.loadTemplates();
    this.form.get('templateId')?.valueChanges.subscribe((value) => {
      this.selectedName.set(value || null);
      const template = this.templates().find(t => t.name === value);
      if (template) {
        // El paciente ve este nombre en «Mi Dieta»: sin el sufijo «- Copia»,
        // que solo tiene sentido en la biblioteca de menús.
        this.form.patchValue({ name: template.name });
      }
    });
  }

  private loadTemplates() {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.loadingTemplates.set(true);
    this.templateService.search(tenantId, 0, 100).subscribe({
      next: (page) => {
        this.templates.set(page.content || []);
        this.loadingTemplates.set(false);
      },
      error: () => this.loadingTemplates.set(false),
    });
  }

  /**
   * Abre la previsualización de la plantilla elegida sin cerrar este diálogo,
   * para no asignar a ciegas: el diálogo se apila encima y al cerrarlo se
   * vuelve al formulario con lo ya escrito.
   */
  previewTemplate() {
    const template = this.selectedTemplate();
    if (!template) return;

    this.modal.open<void, TemplatePreviewDialogInput>(TemplatePreviewDialog, {
      label: this.transloco.translate('menu_history.preview_dialog'),
      size: 'l',
      data: { templateId: template.id, templateName: template.name },
    }).subscribe();
  }

  submit() {
    if (this.form.invalid) return;

    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.context.data?.userId;
    if (!tenantId || !userId) return;

    const raw = this.form.getRawValue();
    const template = this.templates().find(t => t.name === raw.templateId);
    if (!template) return;

    this.saving.set(true);
    this.templateService.instantiate(tenantId, template.id, {
      appUserId: userId,
      name: raw.name!,
      isActive: raw.isActive ?? true,
    }).subscribe({
      next: (menu) => {
        this.saving.set(false);
        this.context.$implicit.next(menu);
        this.context.$implicit.complete();
      },
      error: () => this.saving.set(false),
    });
  }
}
