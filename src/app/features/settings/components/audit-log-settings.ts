import { Component, inject, OnInit, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiDropdown, TuiInput, TuiLabel, TuiTextfield } from '@taiga-ui/core';
import { TuiChevron, TuiDataListWrapper, TuiInputDate, TuiSelect } from '@taiga-ui/kit';
import { TuiDay } from '@taiga-ui/cdk';
import { TuiTable } from '@taiga-ui/addon-table';

import { AuditLogService } from '../../../core/api/services/audit-log.api';
import {
  AUDITED_ENTITIES,
  AuditAction,
  AuditFieldChange,
  AuditLogEntry,
  AuditLogQuery,
} from '../../../core/api/models/audit.model';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { EmptyState } from '../../../shared/ui/empty-state';
import { formatInstantWithTime } from '../../../shared/utils/date';

const PAGE_SIZE = 50;

interface ChangeRow {
  field: string;
  before: string;
  after: string;
}

/**
 * Ajustes → Auditoría (T15/T16). Solo ADMIN (`VIEW_AUDIT_LOG`).
 *
 * Registro de quién creó, cambió o borró cada dato clínico. Por minimización
 * solo se guardan los campos que cambiaron, así que un alta o un borrado
 * aparecen sin detalle: la fila sigue en su tabla.
 */
@Component({
  selector: 'app-audit-log-settings',
  standalone: true,
  imports: [
    FormsModule, TranslocoDirective, TuiButton, TuiTable, EmptyState,
    TuiTextfield, TuiLabel, TuiInput, TuiDropdown, TuiChevron, TuiSelect, TuiDataListWrapper, TuiInputDate,
  ],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './audit-log-settings.html',
})
export class AuditLogSettings implements OnInit {
  private readonly api = inject(AuditLogService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly transloco = inject(TranslocoService);

  readonly entities = AUDITED_ENTITIES;
  readonly actions: AuditAction[] = ['CREATE', 'UPDATE', 'DELETE'];

  entity = '';
  action: AuditAction | '' = '';
  actor = '';
  /** Días locales; se convierten a instantes (inicio y fin del día) al consultar. */
  from: TuiDay | null = null;
  to: TuiDay | null = null;

  /** `''` = «Todas»: los selectores de Taiga necesitan un valor para esa opción. */
  readonly entityItems: string[] = ['', ...AUDITED_ENTITIES];
  readonly actionItems: (AuditAction | '')[] = ['', ...this.actions];
  readonly entityStringify = (entity: string): string =>
    entity ? this.entityLabel(entity) : this.transloco.translate('audit.all');
  readonly actionStringify = (action: AuditAction | ''): string =>
    this.transloco.translate(action ? `audit.action_${action.toLowerCase()}` : 'audit.all');

  readonly entries = signal<AuditLogEntry[]>([]);
  readonly total = signal(0);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly loadError = signal(false);
  readonly expanded = signal<Set<string>>(new Set());
  private page = 0;

  ngOnInit(): void {
    this.search();
  }

  search(): void {
    this.page = 0;
    this.loading.set(true);
    this.loadError.set(false);
    this.fetch(0, (page) => {
      this.entries.set(page.content);
      this.total.set(page.page.totalElements);
      this.loading.set(false);
    }, () => {
      this.loading.set(false);
      this.loadError.set(true);
    });
  }

  clearFilters(): void {
    this.entity = '';
    this.action = '';
    this.actor = '';
    this.from = null;
    this.to = null;
    this.search();
  }

  loadMore(): void {
    this.loadingMore.set(true);
    this.fetch(this.page + 1, (page) => {
      this.page = page.page.number;
      this.entries.update((list) => [...list, ...page.content]);
      this.loadingMore.set(false);
    }, () => this.loadingMore.set(false));
  }

  hasMore(): boolean {
    return this.entries().length < this.total();
  }

  private fetch(page: number, next: (p: { content: AuditLogEntry[]; page: { number: number; totalElements: number } }) => void,
                error: () => void): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    const query: AuditLogQuery = {
      entity: this.entity || undefined,
      action: this.action || undefined,
      actor: this.actor.trim() || undefined,
      from: this.from ? this.from.toLocalNativeDate().toISOString() : undefined,
      to: this.to ? new Date(this.to.append({ day: 1 }).toLocalNativeDate().getTime() - 1).toISOString() : undefined,
      page,
      size: PAGE_SIZE,
    };
    this.api.search(tenantId, query).subscribe({ next, error });
  }

  toggle(id: string): void {
    this.expanded.update((set) => {
      const copy = new Set(set);
      if (copy.has(id)) copy.delete(id); else copy.add(id);
      return copy;
    });
  }

  isExpanded(id: string): boolean {
    return this.expanded().has(id);
  }

  /** Filas `campo: antes → después`. En archivos (foto de metadatos) solo hay «después». */
  changeRows(entry: AuditLogEntry): ChangeRow[] {
    if (!entry.changes) return [];
    return Object.entries(entry.changes).map(([field, value]) => {
      const isChange = value !== null && typeof value === 'object' && ('before' in value || 'after' in value);
      const change = (isChange ? value : { after: value }) as AuditFieldChange;
      return { field, before: this.show(change.before), after: this.show(change.after) };
    });
  }

  private show(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }

  entityLabel(entity: string): string {
    const key = `audit.entity_${entity}`;
    const label = this.transloco.translate(key);
    return label === key ? entity : label;
  }

  actionIcon(action: AuditAction): string {
    return action === 'CREATE' ? 'fa-solid fa-plus' : action === 'UPDATE' ? 'fa-solid fa-pen' : 'fa-solid fa-trash-can';
  }

  actionClass(action: AuditAction): string {
    return action === 'CREATE'
      ? 'bg-green-50 text-green-700 dark:bg-green-900/20 dark:text-green-300'
      : action === 'UPDATE'
        ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300'
        : 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-300';
  }

  formatDate(iso: string): string {
    return formatInstantWithTime(iso);
  }
}
