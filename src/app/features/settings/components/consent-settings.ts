import { Component, computed, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiBadge, TuiSwitch } from '@taiga-ui/kit';

import { ConsentService } from '../../../core/api/services/consent.api';
import { TenantBrandingService } from '../../../core/api/services/tenant-branding.api';
import { TenantService } from '../../../core/api/services/tenant.api';
import {
  ConsentDocument,
  ConsentDocumentStatus,
} from '../../../core/api/models/consent.model';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { ConfirmService, NotificationService } from '../../../core/ui';
import { EmptyState } from '../../../shared/ui/empty-state';
import { MarkdownView } from '../../../shared/ui/markdown-view/markdown-view';
import { formatInstantWithTime } from '../../../shared/utils/date';

type BadgeAppearance = 'positive' | 'warning' | 'neutral';

/**
 * Ajustes → Consentimiento (Fase 1C · C1).
 *
 * Lista de versiones + publicación con confirmación; los borradores se redactan
 * en su propia página (`/settings/consent/:id`). El interruptor `consent_required` se guarda por `PATCH` para
 * no pisar el resto de preferencias del centro.
 */
@Component({
  selector: 'app-consent-settings',
  standalone: true,
  imports: [FormsModule, TranslocoDirective, TuiButton, TuiBadge, TuiSwitch, EmptyState, MarkdownView],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './consent-settings.html',
})
export class ConsentSettings implements OnInit {
  private readonly consentService = inject(ConsentService);
  private readonly tenantBrandingService = inject(TenantBrandingService);
  private readonly tenantService = inject(TenantService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly router = inject(Router);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly documents = signal<ConsentDocument[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly selectedId = signal<string | null>(
    // Al volver del editor, `?doc=` deja a la vista el borrador recién guardado.
    inject(ActivatedRoute).snapshot.queryParamMap.get('doc')
  );

  readonly consentRequired = signal(false);
  readonly savingRequired = signal(false);
  readonly savingPublish = signal(false);

  /** El documento publicado que estaría vigente (como mucho hay uno). */
  readonly publishedDocument = computed(
    () => this.documents().find((doc) => doc.status === 'PUBLISHED') ?? null
  );

  readonly selected = computed<ConsentDocument | null>(() => {
    const all = this.documents();
    const id = this.selectedId();
    return all.find((doc) => doc.id === id) ?? all[0] ?? null;
  });

  readonly formatInstant = formatInstantWithTime;

  ngOnInit(): void {
    this.loadDocuments();
    this.loadRequiredPreference();
  }

  private tenantId(): string | null {
    return this.tenantCtx.currentTenantId();
  }

  loadDocuments(selectId?: string): void {
    const tenantId = this.tenantId();
    if (!tenantId) return;

    this.loading.set(true);
    this.loadError.set(false);
    this.consentService.listDocuments(tenantId).subscribe({
      next: (documents) => {
        const sorted = [...(documents ?? [])].sort((a, b) => b.version - a.version);
        this.documents.set(sorted);
        this.loading.set(false);
        if (selectId) {
          this.selectedId.set(selectId);
        } else if (!this.selectedId() && sorted[0]) {
          this.selectedId.set(sorted[0].id);
        }
      },
      error: () => {
        this.documents.set([]);
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  private loadRequiredPreference(): void {
    const tenantId = this.tenantId();
    if (!tenantId) return;

    // El perfil del tenant ya suele estar cargado; si no, se pide.
    const profile = this.tenantCtx.tenantProfile();
    if (profile) {
      this.consentRequired.set(profile.preferences?.consent_required === true);
      return;
    }

    this.tenantService.getProfile(tenantId).subscribe({
      next: (fresh) => this.consentRequired.set(fresh?.preferences?.consent_required === true),
    });
  }

  select(doc: ConsentDocument): void {
    this.selectedId.set(doc.id);
  }

  statusAppearance(status: ConsentDocumentStatus): BadgeAppearance {
    switch (status) {
      case 'PUBLISHED':
        return 'positive';
      case 'DRAFT':
        return 'warning';
      default:
        return 'neutral';
    }
  }

  statusLabelKey(status: ConsentDocumentStatus): string {
    return `consent.status_${status.toLowerCase()}`;
  }

  /** Crear un borrador desde cero (o con el texto de otra versión). */
  createDocument(from?: ConsentDocument): void {
    void this.router.navigate(['/settings/consent/new'], { queryParams: from ? { from: from.id } : {} });
  }

  editDraft(doc: ConsentDocument): void {
    if (doc.status !== 'DRAFT') return;
    void this.router.navigate(['/settings/consent', doc.id]);
  }

  publish(doc: ConsentDocument): void {
    if (doc.status !== 'DRAFT' || this.savingPublish()) return;

    this.confirm
      .confirm({
        label: this.transloco.translate('consent.publish_confirm_title'),
        // Sin versión vigente no hay nada que retirar.
        content: this.transloco.translate(
          this.publishedDocument() ? 'consent.publish_confirm_content' : 'consent.publish_confirm_content_first'
        ),
        yes: this.transloco.translate('consent.publish'),
        no: this.transloco.translate('common.cancel'),
        size: 's',
      })
      .subscribe((confirmed) => {
        if (!confirmed) return;

        const tenantId = this.tenantId();
        if (!tenantId) return;

        this.savingPublish.set(true);
        this.consentService.publishDocument(tenantId, doc.id).subscribe({
          next: (published) => {
            this.savingPublish.set(false);
            this.notify.success(this.transloco.translate('consent.published'));
            this.loadDocuments(published?.id ?? doc.id);
          },
          error: () => {
            this.savingPublish.set(false);
            this.loadDocuments(doc.id);
          },
        });
      });
  }

  toggleRequired(enabled: boolean): void {
    if (this.savingRequired() || !this.publishedDocument()) return;

    const tenantId = this.tenantId();
    if (!tenantId) return;

    const previous = this.consentRequired();
    this.consentRequired.set(enabled);
    if (!enabled) {
      this.saveRequired(tenantId, enabled, previous);
      return;
    }

    // Activarlo bloquea en el acto a todos los pacientes que no hayan aceptado: se confirma.
    this.confirm
      .confirm({
        label: this.transloco.translate('consent.required_confirm_title'),
        content: this.transloco.translate('consent.required_confirm_content'),
        yes: this.transloco.translate('consent.required_confirm_yes'),
        no: this.transloco.translate('common.cancel'),
        size: 's',
      })
      .subscribe((confirmed) => {
        if (confirmed) {
          this.saveRequired(tenantId, enabled, previous);
        } else {
          this.consentRequired.set(previous);
        }
      });
  }

  private saveRequired(tenantId: string, enabled: boolean, previous: boolean): void {
    this.savingRequired.set(true);

    this.tenantBrandingService.patchPreferences(tenantId, { consent_required: enabled }).subscribe({
      next: (preferences) => {
        this.savingRequired.set(false);
        this.consentRequired.set(preferences?.consent_required === true);
        this.tenantCtx.tenantProfile.update((tenant) =>
          tenant
            ? { ...tenant, preferences: { ...tenant.preferences, ...preferences } }
            : tenant
        );
        this.notify.success(this.transloco.translate('consent.required_saved'));
      },
      error: () => {
        this.savingRequired.set(false);
        this.consentRequired.set(previous);
      },
    });
  }
}
