import { Component, computed, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiSwitch, TuiSkeleton } from '@taiga-ui/kit';
import { TuiTable } from '@taiga-ui/addon-table';
import { SkeletonComponent } from 'boneyard-js/angular';

import { FormService } from '../../core/api/services/form.api';
import { FormTemplateSummary } from '../../core/api/models/form.model';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { ListSkeleton } from '../../shared/ui/list-skeleton';
import { NotificationService } from '../../core/ui';
import { problemDetailMessage } from '../../core/http/error.interceptor';
import { formatInstant } from '../../shared/utils/date';

/**
 * Sección "Formularios" (Fase 1C · C2): plantillas versionadas del centro.
 *
 * Listado con versión, número de preguntas y estado activo. Crear, editar y
 * duplicar abren el constructor (`/forms/new` y `/forms/:id`).
 */
@Component({
  selector: 'app-forms-list',
  standalone: true,
  imports: [TuiSkeleton, SkeletonComponent, ListSkeleton, RouterModule, FormsModule, TranslocoDirective, TuiButton, TuiBadge, TuiSwitch, TuiTable, EmptyState],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './forms-list.page.html',
})
export default class FormsListPage implements OnInit {
  private readonly formService = inject(FormService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly templates = signal<FormTemplateSummary[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  /** Plantilla cuyo interruptor está guardándose. */
  readonly savingId = signal<string | null>(null);

  readonly activeCount = computed(() => this.templates().filter((template) => template.active).length);
  readonly formatInstant = formatInstant;

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) {
      this.loading.set(false);
      return;
    }

    this.loading.set(true);
    this.loadError.set(false);
    this.formService.listTemplates(tenantId).subscribe({
      next: (templates) => {
        this.templates.set(templates ?? []);
        this.loading.set(false);
      },
      error: () => {
        this.templates.set([]);
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  create(): void {
    void this.router.navigate(['/forms', 'new']);
  }

  edit(template: FormTemplateSummary): void {
    void this.router.navigate(['/forms', template.id]);
  }

  /** Duplicar abre el constructor con el esquema de la plantilla elegida. */
  duplicate(template: FormTemplateSummary): void {
    void this.router.navigate(['/forms', 'new'], { queryParams: { from: template.id } });
  }

  toggleActive(template: FormTemplateSummary, active: boolean): void {
    if (this.savingId()) return;
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.savingId.set(template.id);
    this.formService.setTemplateActive(tenantId, template.id, active).subscribe({
      next: (updated) => {
        this.savingId.set(null);
        this.templates.update((list) =>
          list.map((item) =>
            item.id === template.id ? { ...item, active: updated?.active ?? active } : item
          )
        );
        this.notify.success(
          this.transloco.translate(active ? 'forms.activated' : 'forms.deactivated')
        );
      },
      error: (error) => {
        this.savingId.set(null);
        // El error genérico ya lo muestra el interceptor; se recarga para que
        // el interruptor no quede en un estado que el backend no aceptó.
        this.notify.error(
          problemDetailMessage(error) ?? this.transloco.translate('forms.toggle_error')
        );
        this.load();
      },
    });
  }
}
