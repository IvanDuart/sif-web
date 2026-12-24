import { Component, OnInit, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiCheckbox } from '@taiga-ui/core';
import { TuiButtonLoading } from '@taiga-ui/kit';

import { ConsentService } from '../../core/api/services/consent.api';
import { ConsentCurrent, mustAcceptConsent } from '../../core/api/models/consent.model';
import { TenantMembershipDto } from '../../core/api/models/user.model';
import { AuthService } from '../../core/auth/auth.service';
import { problemDetailCode } from '../../core/http/error.interceptor';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import { MarkdownView } from '../../shared/ui/markdown-view/markdown-view';
import { TenantLogo } from '../../shared/ui/tenant-logo';

/**
 * Pantalla de consentimiento informado del paciente. Bloquea el resto de la
 * aplicación hasta que acepta la versión vigente del centro (la misma pantalla
 * que la app). Llegan aquí `consentGuard` al entrar y `errorInterceptor` con
 * un `403 CONSENT_REQUIRED` durante la sesión.
 *
 * Desde aquí también puede cambiar de centro o cerrar sesión: no aceptar no
 * debe dejarle encerrado.
 */
@Component({
  selector: 'app-consent-page',
  standalone: true,
  imports: [FormsModule, TranslocoDirective, TuiButton, TuiButtonLoading, TuiCheckbox, MarkdownView, TenantLogo],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './consent.page.html',
})
export default class ConsentPage implements OnInit {
  private readonly consentService = inject(ConsentService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly current = signal<ConsentCurrent | null>(null);
  readonly agreed = signal(false);
  readonly accepting = signal(false);

  readonly tenantName = computed(() => this.tenantCtx.currentMembership()?.tenantName ?? '');
  /** Otros centros del usuario, para salir de aquí sin aceptar. */
  readonly otherTenants = computed<TenantMembershipDto[]>(() => {
    const currentId = this.tenantCtx.currentTenantId();
    return (this.authService.user()?.memberships ?? []).filter((m) => m.tenantId !== currentId);
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.loading.set(true);
    this.loadError.set(false);
    this.consentService.getCurrent(tenantId, true).subscribe({
      next: (current) => {
        // Nada que aceptar (ya aceptado, no exigido o sin versión): al panel.
        if (!mustAcceptConsent(current)) {
          this.router.navigateByUrl('/dashboard');
          return;
        }
        this.current.set(current);
        this.agreed.set(false);
        this.loading.set(false);
      },
      error: () => {
        this.loadError.set(true);
        this.loading.set(false);
      },
    });
  }

  accept(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const document = this.current()?.document;
    if (!tenantId || !document || !this.agreed()) return;

    this.accepting.set(true);
    this.consentService.acceptSilently(tenantId, document.id).subscribe({
      next: () => {
        this.accepting.set(false);
        this.router.navigateByUrl('/dashboard');
      },
      error: (error: HttpErrorResponse) => {
        this.accepting.set(false);
        if (problemDetailCode(error) === 'error.consent_version_outdated') {
          // El centro publicó otra versión mientras la leía: se muestra la nueva.
          this.notify.warning(this.transloco.translate('consent_gate.outdated'));
          this.load();
          return;
        }
        this.notify.error(this.transloco.translate('consent_gate.accept_error'));
      },
    });
  }

  switchTenant(tenant: TenantMembershipDto): void {
    this.authService.selectTenant(tenant);
  }

  logout(): void {
    this.authService.logout();
  }
}
