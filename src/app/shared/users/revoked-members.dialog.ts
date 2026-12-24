import { Component, computed, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiDialogContext } from '@taiga-ui/core';
import { injectContext } from '@taiga-ui/polymorpheus';

import { RevokedMemberDto, UserTenantRoleService } from '../../core/api/services/user-tenant-role.api';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { ConfirmService, NotificationService } from '../../core/ui';
import { EmptyState } from '../ui/empty-state';
import { formatInstantWithTime } from '../utils/date';

export interface RevokedMembersDialogData {
  /** `PATIENT` para la lista de pacientes, `STAFF` para la del equipo. */
  roleType: 'PATIENT' | 'STAFF';
}

/**
 * «Dados de baja» (T15/T16): la baja de un usuario es soft delete, así que sus
 * datos siguen en el centro y se puede reactivar con el rol que tenía.
 * Devuelve `true` al cerrar si se reactivó a alguien, para recargar la lista.
 */
@Component({
  selector: 'app-revoked-members-dialog',
  standalone: true,
  imports: [TranslocoDirective, TuiButton, EmptyState],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div *transloco="let t" class="flex flex-col gap-4">
      <p class="text-sm text-surface-500">{{ t('users.revoked_hint') }}</p>

      @if (loading()) {
        <div class="flex justify-center py-8"><div class="loading-spinner"></div></div>
      } @else if (loadError()) {
        <div class="flex flex-col items-start gap-3">
          <p class="text-sm text-surface-600 dark:text-surface-300">{{ t('users.revoked_load_error') }}</p>
          <button type="button" tuiButton appearance="secondary" (click)="load()">
            <i class="fa-solid fa-rotate-right mr-1" aria-hidden="true"></i>{{ t('common.retry') }}
          </button>
        </div>
      } @else if (members().length === 0) {
        <app-empty-state
          compact
          icon="fa-solid fa-user-slash"
          [title]="t('users.revoked_empty_title')"
          [description]="t('users.revoked_empty_desc')" />
      } @else {
        <ul class="flex max-h-[60vh] flex-col divide-y divide-line overflow-y-auto">
          @for (member of members(); track member.userId) {
            <li class="flex flex-wrap items-center gap-3 py-3">
              <div class="min-w-0 flex-1">
                <p class="truncate text-sm font-medium text-surface-900 dark:text-surface-0">{{ fullName(member) }}</p>
                <p class="truncate text-xs text-surface-500">{{ member.email }}</p>
                <p class="text-xs text-surface-400">
                  {{ t('users.revoked_at', { date: formatDate(member.revokedAt) }) }}
                </p>
              </div>
              <button
                type="button"
                tuiButton
                appearance="secondary"
                size="s"
                [disabled]="reactivating() === member.userId"
                (click)="reactivate(member)">
                <i class="fa-solid fa-user-check mr-1" aria-hidden="true"></i>
                {{ t('users.reactivate') }}
              </button>
            </li>
          }
        </ul>
      }
    </div>
  `,
})
export class RevokedMembersDialog implements OnInit {
  private readonly api = inject(UserTenantRoleService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly confirm = inject(ConfirmService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  readonly context = injectContext<TuiDialogContext<boolean, RevokedMembersDialogData>>();

  private readonly all = signal<RevokedMemberDto[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal(false);
  readonly reactivating = signal<string | null>(null);
  private changed = false;

  readonly members = computed(() => this.all().filter(m => m.roleType === this.context.data.roleType));

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.loading.set(true);
    this.loadError.set(false);
    this.api.listRevoked(tenantId).subscribe({
      next: (members) => {
        this.all.set(members);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadError.set(true);
      },
    });
  }

  reactivate(member: RevokedMemberDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.confirm.confirm({
      label: this.transloco.translate('users.reactivate'),
      content: this.transloco.translate('users.reactivate_confirm', { name: this.fullName(member) }),
      yes: this.transloco.translate('common.yes'),
      no: this.transloco.translate('common.no'),
    }).subscribe((ok) => {
      if (!ok) return;
      this.reactivating.set(member.userId);
      this.api.reactivate(tenantId, member.userId).subscribe({
        next: () => {
          this.reactivating.set(null);
          this.changed = true;
          this.all.update(list => list.filter(m => m.userId !== member.userId));
          this.notify.success(
            this.transloco.translate('users.reactivate_success', { name: this.fullName(member) }),
            this.transloco.translate('common.success')
          );
          if (this.members().length === 0) this.close();
        },
        error: () => {
          this.reactivating.set(null);
          this.notify.error(this.transloco.translate('users.reactivate_error'), this.transloco.translate('common.error'));
        },
      });
    });
  }

  close(): void {
    this.context.$implicit.next(this.changed);
    this.context.$implicit.complete();
  }

  fullName(member: RevokedMemberDto): string {
    return [member.firstName, member.lastName].filter(Boolean).join(' ') || member.email;
  }

  formatDate(iso: string): string {
    return formatInstantWithTime(iso);
  }
}
