import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TuiButton, TuiDialogContext, TuiError, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiTextarea } from '@taiga-ui/kit';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';

import { ConsentService } from '../../../core/api/services/consent.api';
import { ConsentDocument } from '../../../core/api/models/consent.model';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { NotificationService } from '../../../core/ui';
import { MarkdownView } from '../../../shared/ui/markdown-view/markdown-view';

import { FieldErrorLink } from '../../../shared/ui/field-error-link';
export interface ConsentDocumentDialogData {
  /** `edit` exige `document`; `create` admite texto de partida. */
  mode: 'create' | 'edit';
  document?: ConsentDocument;
  /** Título inicial (el de la versión copiada). */
  title?: string;
  /** Contenido inicial (copiar de otra versión o plantilla orientativa). */
  content?: string;
  /** Idioma inicial (el de la versión copiada o el del centro). */
  language?: string;
}

/**
 * Editor del borrador de consentimiento: metadatos + markdown con vista
 * previa. No publica: eso se hace desde Ajustes con confirmación explícita.
 */
@Component({
  selector: 'app-consent-document-dialog',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    TuiButton,
    TuiError, FieldErrorLink,
    TuiInput,
    TuiLabel,
    TuiTextfield,
    TuiTextarea,
    MarkdownView,
  ],
  templateUrl: './consent-document.dialog.html',
})
export class ConsentDocumentDialog {
  private readonly fb = inject(FormBuilder);
  private readonly consentService = inject(ConsentService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  readonly context = injectContext<TuiDialogContext<ConsentDocument | null, ConsentDocumentDialogData>>();

  readonly data = this.context.data;
  readonly saving = signal(false);
  readonly usedTemplate = signal(false);

  readonly form = this.fb.group({
    language: [this.data.language ?? 'es', [Validators.required, Validators.maxLength(10)]],
    title: [this.data.document?.title ?? this.data.title ?? '', [Validators.required, Validators.maxLength(200)]],
    content: [this.data.document?.content ?? this.data.content ?? '', [
      Validators.required,
      Validators.maxLength(100000),
    ]],
  });

  readonly content = signal(this.form.controls.content.value ?? '');
  readonly title = signal(this.form.controls.title.value ?? '');

  readonly isEdit = this.data.mode === 'edit';

  /** Vista previa con el texto actual (aunque no pase validación todavía). */
  readonly previewContent = computed(() => this.content());

  constructor() {
    this.form.controls.content.valueChanges.subscribe((value) => this.content.set(value ?? ''));
    this.form.controls.title.valueChanges.subscribe((value) => this.title.set(value ?? ''));
  }

  /** Rellena el texto de partida; queda como contenido editable. */
  useTemplate(): void {
    const template = this.transloco.translate('consent.template_content');
    this.form.controls.content.setValue(template);
    this.form.controls.content.markAsDirty();
    this.usedTemplate.set(true);
  }

  save(): void {
    if (this.saving()) return;

    this.form.markAllAsTouched();
    if (this.form.invalid) return;

    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    const raw = this.form.getRawValue();
    const request = {
      language: (raw.language ?? '').trim(),
      title: (raw.title ?? '').trim(),
      content: raw.content ?? '',
    };

    this.saving.set(true);
    const document = this.data.document;
    const call = document
      ? this.consentService.updateDocument(tenantId, document.id, request)
      : this.consentService.createDocument(tenantId, request);

    call.subscribe({
      next: (saved) => {
        this.notify.success(
          this.transloco.translate(this.isEdit ? 'consent.draft_saved' : 'consent.draft_created')
        );
        this.context.$implicit.next(saved);
        this.context.$implicit.complete();
      },
      error: () => this.saving.set(false),
    });
  }

  cancel(): void {
    this.context.$implicit.complete();
  }
}
