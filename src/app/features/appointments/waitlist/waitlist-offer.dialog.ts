import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import {
  TuiButton,
  TuiCheckbox,
  TuiDropdown,
  TuiLabel,
  TuiTextfield,
  type TuiDialogContext,
} from '@taiga-ui/core';
import { TuiChevron, TuiDataListWrapper, TuiInputDate, TuiInputTime, TuiSelect } from '@taiga-ui/kit';
import { injectContext } from '@taiga-ui/polymorpheus';

import { WaitlistService } from '../../../core/api/services/waitlist.api';
import { UserTenantRoleService } from '../../../core/api/services/user-tenant-role.api';
import { WaitlistEntryDto, WaitlistOfferDto } from '../../../core/api/models/waitlist.model';
import { resolveWaitlistError } from '../../../core/api/waitlist-errors';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { AuthService } from '../../../core/auth/auth.service';
import { NotificationService } from '../../../core/ui';
import { currentDateLocale } from '../../../shared/utils/date';
import { dayToIso, localToIso, summarizeEntry, timeToString } from '../../../shared/waitlist/waitlist-format';

export interface WaitlistOfferDialogData {
  /** Hueco ya conocido (p. ej. la cita recién cancelada). Sin él se elige a mano. */
  nutritionistId?: string;
  startTime?: string;
  endTime?: string;
  typeId?: string | null;
  sourceAppointmentId?: string | null;
  /** Candidatos ya consultados, para no repetir la petición. */
  candidates?: WaitlistEntryDto[];
}

interface NutritionistOption {
  id: string;
  label: string;
}

interface CandidateRow {
  entry: WaitlistEntryDto;
  selected: boolean;
}

/**
 * Ofrecer un hueco a la lista de espera (P10, solo staff).
 *
 * Se ofrece a varios pacientes a la vez y el primero que acepta se queda la
 * cita; por eso todos los candidatos vienen marcados y el nutricionista quita
 * los que no quiera avisar.
 */
@Component({
  selector: 'app-waitlist-offer-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    TuiButton,
    TuiCheckbox,
    TuiChevron,
    TuiDataListWrapper,
    TuiDropdown,
    TuiInputDate,
    TuiInputTime,
    TuiLabel,
    TuiSelect,
    TuiTextfield,
  ],
  template: `
    <div *transloco="let t" class="flex flex-col gap-4">
      @if (fixedSlot) {
        <p class="rounded-sm border border-line px-3 py-2 text-sm tabular-nums">
          <i class="fa-regular fa-clock mr-1.5" aria-hidden="true"></i>{{ slotLabel() }}
        </p>
      } @else {
        <div class="grid grid-cols-2 gap-3">
          <label tuiLabel for="woNutri" class="col-span-2 w-full">
            <span>{{ t('waitlist.field_nutritionist') }}</span>
            <tui-textfield tuiChevron [stringify]="stringifyOption" [tuiTextfieldCleaner]="false">
              <input
                id="woNutri"
                tuiSelect
                [ngModel]="selectedNutritionist()"
                (ngModelChange)="nutritionistId.set($event?.id ?? null); clearCandidates()" />
              <tui-data-list-wrapper *tuiDropdown [items]="nutritionists()" />
            </tui-textfield>
          </label>
          <label tuiLabel for="woDate" class="col-span-2 w-full">
            <span>{{ t('waitlist.field_date') }}</span>
            <tui-textfield>
              <input id="woDate" tuiInputDate [ngModel]="date()" (ngModelChange)="date.set($event); clearCandidates()" />
              <tui-calendar *tuiDropdown />
            </tui-textfield>
          </label>
          <label tuiLabel for="woFrom" class="w-full">
            <span>{{ t('waitlist.field_start') }}</span>
            <tui-textfield>
              <input id="woFrom" tuiInputTime [ngModel]="start()" (ngModelChange)="start.set($event); clearCandidates()" />
            </tui-textfield>
          </label>
          <label tuiLabel for="woTo" class="w-full">
            <span>{{ t('waitlist.field_end') }}</span>
            <tui-textfield>
              <input id="woTo" tuiInputTime [ngModel]="end()" (ngModelChange)="end.set($event); clearCandidates()" />
            </tui-textfield>
          </label>
        </div>
        @if (rows() === null) {
          <button tuiButton type="button" appearance="secondary" [disabled]="!canSearch() || loading()" (click)="search()">
            {{ loading() ? t('common.loading') : t('waitlist.find_candidates') }}
          </button>
        }
      }

      @if (rows(); as list) {
        @if (list.length === 0) {
          <p class="text-sm text-surface-500">{{ t('waitlist.no_candidates') }}</p>
        } @else {
          <section class="flex flex-col gap-2">
            <p class="text-xs text-surface-500">{{ t('waitlist.candidates_hint') }}</p>
            <ul class="max-h-[40vh] divide-y divide-line overflow-y-auto rounded-sm border border-line">
              @for (row of list; track row.entry.id; let i = $index) {
                <li class="flex items-start gap-3 px-3 py-2">
                  <input
                    type="checkbox"
                    tuiCheckbox
                    class="mt-1"
                    [ngModel]="row.selected"
                    [attr.aria-label]="row.entry.patientName"
                    (ngModelChange)="toggle(i)" />
                  <div class="min-w-0">
                    <p class="text-sm font-medium">{{ row.entry.patientName }}</p>
                    <p class="text-xs text-surface-500">{{ summary(row.entry) }}</p>
                    @if (row.entry.appointmentStartTime) {
                      <p class="text-xs text-surface-400">
                        {{ t('waitlist.wants_to_advance', { date: formatDate(row.entry.appointmentStartTime) }) }}
                      </p>
                    }
                  </div>
                </li>
              }
            </ul>
          </section>
        }
      }

      @if (error()) {
        <p class="text-sm text-[color:var(--err)]" role="alert">{{ error() }}</p>
      }

      @if (rows()?.length) {
        <div class="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <button tuiButton type="button" appearance="primary" [disabled]="selectedCount() === 0 || saving()" (click)="send()">
            {{ saving() ? t('common.loading') : t('waitlist.send_offer', { n: selectedCount() }) }}
          </button>
          <span class="text-xs text-surface-400">{{ t('waitlist.first_wins') }}</span>
        </div>
      }
    </div>
  `,
})
export class WaitlistOfferDialog implements OnInit {
  private readonly waitlist = inject(WaitlistService);
  private readonly users = inject(UserTenantRoleService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly auth = inject(AuthService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);

  readonly context = injectContext<TuiDialogContext<WaitlistOfferDto | undefined, WaitlistOfferDialogData>>();
  readonly data = this.context.data ?? {};
  readonly fixedSlot = !!(this.data.nutritionistId && this.data.startTime && this.data.endTime);

  readonly nutritionists = signal<NutritionistOption[]>([]);
  readonly nutritionistId = signal<string | null>(this.data.nutritionistId ?? this.auth.user()?.id ?? null);
  readonly selectedNutritionist = computed(
    () => this.nutritionists().find(o => o.id === this.nutritionistId()) ?? null
  );
  readonly date = signal<TuiDay | null>(TuiDay.currentLocal());
  readonly start = signal<TuiTime | null>(null);
  readonly end = signal<TuiTime | null>(null);

  protected readonly stringifyOption = (option: NutritionistOption): string => option.label;

  readonly rows = signal<CandidateRow[] | null>(null);
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly error = signal('');

  readonly selectedCount = computed(() => (this.rows() ?? []).filter(r => r.selected).length);
  readonly canSearch = computed(() => !!this.slot());

  /** Hueco en ISO UTC, o `null` si los campos no forman un rango válido. */
  readonly slot = computed<{ nutritionistId: string; startTime: string; endTime: string } | null>(() => {
    if (this.fixedSlot) {
      return { nutritionistId: this.data.nutritionistId!, startTime: this.data.startTime!, endTime: this.data.endTime! };
    }
    const nutritionistId = this.nutritionistId();
    const date = dayToIso(this.date());
    const startTime = localToIso(date, timeToString(this.start()));
    const endTime = localToIso(date, timeToString(this.end()));
    if (!nutritionistId || !startTime || !endTime || endTime <= startTime) return null;
    return { nutritionistId, startTime, endTime };
  });

  readonly slotLabel = computed(() => {
    const slot = this.slot();
    if (!slot) return '';
    const start = new Date(slot.startTime);
    const end = new Date(slot.endTime);
    const day = start.toLocaleDateString(currentDateLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
    const hour = (d: Date) => d.toLocaleTimeString(currentDateLocale(), { hour: '2-digit', minute: '2-digit' });
    return `${day}, ${hour(start)}–${hour(end)}`;
  });

  ngOnInit(): void {
    if (this.data.candidates) {
      this.setRows(this.data.candidates);
    } else if (this.fixedSlot) {
      this.search();
    }
    if (!this.fixedSlot) this.loadNutritionists();
  }

  clearCandidates(): void {
    this.rows.set(null);
    this.error.set('');
  }

  search(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const slot = this.slot();
    if (!tenantId || !slot) return;
    this.loading.set(true);
    this.error.set('');
    this.waitlist.candidates(tenantId, slot.nutritionistId, slot.startTime, slot.endTime).subscribe({
      next: list => {
        this.loading.set(false);
        this.setRows(list);
      },
      error: err => {
        this.loading.set(false);
        this.error.set(resolveWaitlistError(err, 'waitlist.load_error', key => this.transloco.translate(key)));
      },
    });
  }

  toggle(index: number): void {
    this.rows.update(rows => rows?.map((r, i) => (i === index ? { ...r, selected: !r.selected } : r)) ?? null);
  }

  send(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const slot = this.slot();
    const rows = this.rows();
    if (!tenantId || !slot || !rows || this.selectedCount() === 0) return;
    this.saving.set(true);
    this.error.set('');
    this.waitlist.offer(tenantId, {
      ...slot,
      typeId: this.data.typeId ?? null,
      sourceAppointmentId: this.data.sourceAppointmentId ?? null,
      entryIds: rows.filter(r => r.selected).map(r => r.entry.id),
    }).subscribe({
      next: offer => {
        this.notify.success(this.transloco.translate('waitlist.offer_sent', { n: offer.recipients.length }));
        this.context.completeWith(offer);
      },
      error: err => {
        this.saving.set(false);
        this.error.set(resolveWaitlistError(err, 'waitlist.offer_error', key => this.transloco.translate(key)));
      },
    });
  }

  summary(entry: WaitlistEntryDto): string {
    return summarizeEntry(entry, (key, params) => this.transloco.translate(key, params), currentDateLocale());
  }

  formatDate(iso: string): string {
    return new Date(iso).toLocaleString(currentDateLocale(), {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }

  private setRows(list: WaitlistEntryDto[]): void {
    this.rows.set(list.map(entry => ({ entry, selected: true })));
  }

  private loadNutritionists(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.users.getUsersByTenantAndType(tenantId, 'STAFF', { size: 100 }).subscribe(page =>
      this.nutritionists.set(
        (page.content ?? [])
          .map(u => ({ id: u.id, label: `${u.firstName} ${u.lastName}`.trim() }))
          .sort((a, b) => a.label.localeCompare(b.label))
      )
    );
  }
}
