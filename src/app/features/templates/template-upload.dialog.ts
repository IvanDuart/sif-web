import { Component, computed, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { aiErrorDetail } from '../../core/http/ai-errors';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiButton, TuiDialogContext, TuiInput } from '@taiga-ui/core';
import { TuiTextarea, TuiFiles } from '@taiga-ui/kit';
import { TranslocoPipe } from '@jsverse/transloco';
import { NotificationService } from '../../core/ui';
import { MenuTemplateService } from '../../core/api/services/menu-template.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { BrandingStore } from '../../core/branding/branding.store';
import { MenuTemplate } from '../../core/api/models/menu-template.model';

@Component({
  selector: 'app-template-upload',
  standalone: true,
  imports: [FormsModule, TuiButton, TuiInput, TuiTextarea, ...TuiFiles, TranslocoPipe],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './template-upload.dialog.html'
})
export class TemplateUploadDialog implements OnInit {
  private readonly templateService = inject(MenuTemplateService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly brandingStore = inject(BrandingStore);
  private readonly notify = inject(NotificationService);
  readonly context = injectContext<TuiDialogContext<MenuTemplate, void>>();

  name = '';
  description = '';

  aiAvailable = signal<boolean | null>(null);
  isLoadingAiStatus = signal(true);
  isUploading = signal(false);
  selectedFile = signal<File | null>(null);

  hasFile = computed(() => this.selectedFile() !== null);

  private readonly MAX_FILE_SIZE = 10 * 1024 * 1024;
  private readonly VALID_FILE_TYPES = [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ];

  ngOnInit() {
    // El branding ya lo resolvió `brandingResolver` antes de que renderizara el Shell.
    this.aiAvailable.set(this.brandingStore.aiEnabled());
    this.isLoadingAiStatus.set(false);
  }

  private validateFile(file: File): string | null {
    if (file.size > this.MAX_FILE_SIZE) {
      return 'Archivo demasiado grande (máx 10MB)';
    }
    if (!this.VALID_FILE_TYPES.includes(file.type)) {
      return 'Tipo de archivo no soportado. Usá PDF, JPG, PNG, DOC o DOCX.';
    }
    return null;
  }

  cancel() {
    this.context.$implicit.complete();
  }

  onFileSelected(file: File | null) {
    if (!file) {
      this.selectedFile.set(null);
      return;
    }

    const validationError = this.validateFile(file);
    if (validationError) {
      this.notify.warning(validationError);
      return;
    }

    this.selectedFile.set(file);
  }

  removeFile() {
    this.selectedFile.set(null);
  }

  submit() {
    const file = this.selectedFile();
    const tenantId = this.tenantCtx.currentTenantId();
    if (!file || !tenantId) return;

    this.isUploading.set(true);

    this.templateService.upload(tenantId, file, this.name || undefined, this.description || undefined).subscribe({
      next: (createdTemplate) => {
        this.notify.success('Plantilla extraída y creada correctamente');
        this.context.$implicit.next(createdTemplate);
        this.context.$implicit.complete();
      },
      error: (error: HttpErrorResponse) => {
        this.isUploading.set(false);
        // El backend explica el 4xx y el 503 de la IA (IA desactivada, clave sin
        // configurar o rechazada, Gemini caído o con una respuesta ilegible).
        this.notify.error(aiErrorDetail(error) ?? 'Error del servidor al procesar el archivo. Intentá de nuevo.', 8000);
      }
    });
  }
}
