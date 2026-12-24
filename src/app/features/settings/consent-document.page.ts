import { Component, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiError, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';

import { ConsentDocument } from '../../core/api/models/consent.model';
import { ConsentService } from '../../core/api/services/consent.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import { HasUnsavedChanges } from '../../core/ui/unsaved-changes.guard';
import { FieldErrorLink } from '../../shared/ui/field-error-link';
import { RichTextEditor } from '../../shared/ui/rich-text-editor/rich-text-editor';

/**
 * Redacción de un borrador de consentimiento. `/settings/consent/new` crea uno
 * (con `?from=<id>` parte del texto de otra versión) y `/settings/consent/:id`
 * edita el existente. No publica: eso se hace desde Ajustes, con confirmación.
 */
@Component({
  selector: 'app-consent-document',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    TuiButton,
    TuiError,
    FieldErrorLink,
    TuiInput,
    TuiLabel,
    TuiTextfield,
    RichTextEditor,
  ],
  templateUrl: './consent-document.page.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: { '(window:beforeunload)': 'onBeforeUnload($event)' },
})
export default class ConsentDocumentPage implements OnInit, HasUnsavedChanges {
  private readonly consentService = inject(ConsentService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly route = inject(ActivatedRoute).snapshot;
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  private readonly documentId = this.route.paramMap.get('id') ?? 'new';
  readonly isNew = this.documentId === 'new';

  readonly status = signal<'loading' | 'ready' | 'error' | 'missing' | 'read-only'>('loading');
  readonly saving = signal(false);
  readonly usedTemplate = signal(false);

  readonly form = inject(NonNullableFormBuilder).group({
    language: [
      this.tenantCtx.tenantProfile()?.preferences?.default_language ?? 'es',
      [Validators.required, Validators.maxLength(10)],
    ],
    title: ['', [Validators.required, Validators.maxLength(200)]],
    content: ['', [Validators.required, Validators.maxLength(100000)]],
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const sourceId = this.isNew ? this.route.queryParamMap.get('from') : this.documentId;
    if (!sourceId) {
      this.status.set('ready');
      return;
    }

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.status.set('loading');
    // El backend no ofrece la lectura de un solo documento.
    this.consentService.listDocuments(tenantId).subscribe({
      next: (documents) => this.fill(documents?.find((doc) => doc.id === sourceId)),
      error: () => this.status.set('error'),
    });
  }

  private fill(source: ConsentDocument | undefined): void {
    if (!source) {
      this.status.set('missing');
    } else if (!this.isNew && source.status !== 'DRAFT') {
      this.status.set('read-only');
    } else {
      this.form.reset({ language: source.language, title: source.title, content: source.content });
      this.status.set('ready');
    }
  }

  useTemplate(): void {
    this.form.controls.content.setValue(this.transloco.translate('consent.template_content'));
    this.form.controls.content.markAsDirty();
    this.usedTemplate.set(true);
  }

  save(): void {
    if (this.saving() || this.status() !== 'ready') return;

    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    const { language, title, content } = this.form.getRawValue();
    const request = { language: language.trim(), title: title.trim(), content };

    this.saving.set(true);
    const call = this.isNew
      ? this.consentService.createDocument(tenantId, request)
      : this.consentService.updateDocument(tenantId, this.documentId, request);

    call.subscribe({
      next: (saved) => {
        this.notify.success(this.transloco.translate(this.isNew ? 'consent.draft_created' : 'consent.draft_saved'));
        this.form.markAsPristine();
        this.back(saved.id);
      },
      error: () => this.saving.set(false),
    });
  }

  back(documentId: string | null = this.isNew ? null : this.documentId): void {
    void this.router.navigate(['/settings'], { queryParams: { tab: 'consent', doc: documentId } });
  }

  hasUnsavedChanges(): boolean {
    return this.form.dirty;
  }

  protected onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }
}
