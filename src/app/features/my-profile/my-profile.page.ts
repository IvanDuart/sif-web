import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton } from '@taiga-ui/core';
import { TuiAvatar, TuiButtonLoading, TuiSegmented } from '@taiga-ui/kit';

import { ConsentService } from '../../core/api/services/consent.api';
import { MeService } from '../../core/api/services/me.api';
import { ConsentCurrent } from '../../core/api/models/consent.model';
import { TenantMembershipDto } from '../../core/api/models/user.model';
import { AuthService } from '../../core/auth/auth.service';
import { ThemeService } from '../../core/branding/theme.service';
import { AppLangService } from '../../core/i18n/app-lang.service';
import { AVAILABLE_LANGS, AppLang } from '../../core/i18n/lang';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { ConfirmService, NotificationService } from '../../core/ui';
import { PageHeader } from '../../shared/ui/page-header';

type ConsentState = 'loading' | 'error' | 'not_required' | 'pending' | 'accepted';

/**
 * «Mi perfil» del paciente: lo mismo que la pantalla de perfil de la app.
 * Preferencias (tema, idioma), privacidad (consentimiento y su revocación) y
 * cuenta (cambiar de centro, cerrar sesión, eliminar la cuenta).
 */
@Component({
  selector: 'app-my-profile',
  standalone: true,
  imports: [DatePipe, TranslocoDirective, TuiAvatar, TuiButton, TuiButtonLoading, TuiSegmented, PageHeader],
  templateUrl: './my-profile.page.html',
})
export default class MyProfilePage implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly consentService = inject(ConsentService);
  private readonly meService = inject(MeService);
  private readonly themeService = inject(ThemeService);
  private readonly langService = inject(AppLangService);
  private readonly transloco = inject(TranslocoService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly router = inject(Router);

  readonly user = this.authService.user;
  readonly tenantName = computed(() => this.tenantCtx.currentMembership()?.tenantName ?? '');
  readonly fullName = computed(() => {
    const u = this.user();
    return u ? `${u.firstName ?? ''} ${u.lastName ?? ''}`.trim() : '';
  });
  readonly initials = computed(() => {
    const u = this.user();
    if (u?.firstName && u?.lastName) return `${u.firstName[0]}${u.lastName[0]}`.toUpperCase();
    return (u?.email || '??').substring(0, 2).toUpperCase();
  });

  // ── Preferencias ──
  readonly isDark = computed(() => this.themeService.colorScheme() === 'dark');
  readonly langs = AVAILABLE_LANGS;
  readonly activeLang = signal<AppLang>(this.transloco.getActiveLang() as AppLang);

  // ── Privacidad ──
  readonly consent = signal<ConsentCurrent | null>(null);
  readonly consentState = signal<ConsentState>('loading');
  readonly revoking = signal(false);

  // ── Cuenta ──
  readonly otherTenants = computed<TenantMembershipDto[]>(() => {
    const currentId = this.tenantCtx.currentTenantId();
    return (this.user()?.memberships ?? []).filter((m) => m.tenantId !== currentId);
  });
  readonly deleting = signal(false);

  ngOnInit(): void {
    this.loadConsent();
  }

  setDark(dark: boolean): void {
    if (dark !== this.isDark()) this.themeService.toggleColorScheme();
  }

  setLang(lang: AppLang): void {
    const applied = this.langService.setLang(lang);
    this.activeLang.set(applied);
    // El backend localiza con este idioma las notificaciones push y los avisos.
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid';
    this.meService.updateLocale(timezone, applied).subscribe({ error: () => undefined });
  }

  langLabel(lang: AppLang): string {
    return this.transloco.translate(`my_profile.lang_${lang}`);
  }

  loadConsent(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.consentState.set('loading');
    this.consentService.getCurrent(tenantId, true).subscribe({
      next: (current) => {
        this.consent.set(current);
        if (!current.document || !current.required) this.consentState.set('not_required');
        else this.consentState.set(current.accepted ? 'accepted' : 'pending');
      },
      error: () => this.consentState.set('error'),
    });
  }

  revokeConsent(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.confirm
      .confirm({
        label: this.transloco.translate('my_profile.revoke_confirm_title'),
        content: this.transloco.translate('my_profile.revoke_confirm_content'),
        yes: this.transloco.translate('my_profile.revoke'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.revoking.set(true);
        this.consentService.revoke(tenantId).subscribe({
          next: () => {
            this.revoking.set(false);
            this.notify.success(this.transloco.translate('my_profile.revoked'));
            // Sin consentimiento vigente el centro no le deja seguir: la
            // pantalla de consentimiento se lo vuelve a pedir.
            this.router.navigateByUrl('/consent');
          },
          error: () => this.revoking.set(false),
        });
      });
  }

  switchTenant(tenant: TenantMembershipDto): void {
    this.authService.selectTenant(tenant);
  }

  logout(): void {
    this.authService.logout();
  }

  deleteAccount(): void {
    this.confirm
      .confirm({
        label: this.transloco.translate('my_profile.delete_confirm_title'),
        content: this.transloco.translate('my_profile.delete_confirm_content'),
        yes: this.transloco.translate('my_profile.delete_account'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe((ok) => {
        if (!ok) return;
        this.deleting.set(true);
        this.meService.deleteAccount().subscribe({
          next: () => {
            this.notify.success(this.transloco.translate('my_profile.deleted'));
            this.authService.logout();
          },
          error: () => this.deleting.set(false),
        });
      });
  }
}
