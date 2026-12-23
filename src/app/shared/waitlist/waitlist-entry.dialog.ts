import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiDay, TuiTime } from '@taiga-ui/cdk';
import {
  TuiButton,
  TuiCheckbox,
  TuiDropdown,
  TuiInput,
  TuiLabel,
  TuiTextfield,
  type TuiDialogContext,
} from '@taiga-ui/core';
import {
  TuiChevron,
  TuiChip,
  TuiDataListWrapper,
  TuiInputDate,
  TuiInputTime,
  TuiSelect,
  TuiTextarea,
} from '@taiga-ui/kit';
import { injectContext } from '@taiga-ui/polymorpheus';
import { Subject, debounceTime, distinctUntilChanged, of, switchMap } from 'rxjs';

import { WaitlistService } from '../../core/api/services/waitlist.api';
import { UserTenantRoleService } from '../../core/api/services/user-tenant-role.api';
import { AppointmentService } from '../../core/api/services/appointment.api';
import { AppointmentDto } from '../../core/api/models/appointment.model';
import {
  DAYS_OF_WEEK,
  DayOfWeek,
  WaitlistEntryDto,
  WaitlistEntryRequest,
} from '../../core/api/models/waitlist.model';
import { resolveWaitlistError } from '../../core/api/waitlist-errors';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { NotificationService } from '../../core/ui';
import { isActiveAppointment } from '../appointments/appointment-rules';
import { currentDateLocale } from '../utils/date';
import { dayToIso, parseDay, parseTime, timeToString } from './waitlist-format';

export interface WaitlistEntryDialogData {
  /** Entrada a editar; sin ella se crea una nueva. */
  entry?: WaitlistEntryDto | null;
  /** Staff: elige paciente y nutricionista. Paciente: se apunta a sí mismo. */
  staff: boolean;
  /** Paciente: sus citas activas, para elegir cuál quiere adelantar. */
  activeAppointments?: AppointmentDto[];
  /** Paciente: su nutricionista, para «solo con…». */
  knownNutritionist?: { id: string; name: string } | null;
}

interface Option {
  id: string;
  label: string;
}

/** Opción de un `tuiSelect`; `id: null` es «cualquiera» / «ninguna». */
interface SelectOption {
  id: string | null;
  label: string;
}

/**
 * Alta o edición de una entrada de lista de espera (P10).
 *
 * Todas las preferencias son opcionales: sin ninguna, cualquier hueco encaja.
 * Las horas son locales del centro; el backend las compara en su zona.
 */
@Component({
  selector: 'app-waitlist-entry-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    TuiButton,
    TuiCheckbox,
    TuiChevron,
    TuiChip,
    TuiDataListWrapper,
    TuiDropdown,
    TuiInput,
    TuiInputDate,
    TuiInputTime,
    TuiLabel,
    TuiSelect,
    TuiTextarea,
    TuiTextfield,
  ],
  template: `
    <div *transloco="let t" class="flex flex-col gap-4">
      @if (data.staff && !isEdit) {
        <div class="flex flex-col gap-1.5">
          <label class="text-xs text-surface-500" for="wlPatientSearch">{{ t('waitlist.field_patient') }}</label>
          @if (patient(); as selected) {
            <div class="flex items-center justify-between gap-2 rounded-sm border border-line px-3 py-2 text-sm">
              <span class="font-medium">{{ selected.label }}</span>
              <button tuiButton type="button" appearance="flat" size="xs" (click)="clearPatient()">
                {{ t('waitlist.change_patient') }}
              </button>
            </div>
          } @else {
            <tui-textfield class="w-full" [tuiTextfieldCleaner]="false">
              <input
                id="wlPatientSearch"
                type="search"
                tuiInput
                [placeholder]="t('waitlist.search_patient')"
                [ngModel]="patientQuery()"
                (ngModelChange)="onPatientSearch($event)" />
            </tui-textfield>
            @if (patientOptions().length > 0) {
              <ul class="max-h-48 divide-y divide-line overflow-y-auto rounded-sm border border-line">
                @for (option of patientOptions(); track option.id) {
                  <li>
                    <button
                      type="button"
                      class="w-full px-3 py-2 text-left text-sm hover:bg-surface-100 dark:hover:bg-surface-700"
                      (click)="selectPatient(option)">
                      {{ option.label }}
                    </button>
                  </li>
                }
              </ul>
            }
          }
        </div>
      } @else if (data.staff && data.entry) {
        <p class="text-sm font-medium">{{ data.entry.patientName }}</p>
      }

      @if (data.staff) {
        <label tuiLabel for="wlNutritionist" class="w-full">
          <span>{{ t('waitlist.field_nutritionist') }}</span>
          <tui-textfield tuiChevron [stringify]="stringifyOption" [tuiTextfieldCleaner]="false">
            <input
              id="wlNutritionist"
              tuiSelect
              [ngModel]="selectedNutritionist()"
              (ngModelChange)="nutritionistId.set($event?.id ?? null)" />
            <tui-data-list-wrapper *tuiDropdown [items]="nutritionistOptions()" />
          </tui-textfield>
        </label>
      } @else if (data.knownNutritionist; as known) {
        <label class="flex items-center gap-2 text-sm">
          <input type="checkbox" tuiCheckbox [ngModel]="!!nutritionistId()" (ngModelChange)="toggleOwnNutritionist(known.id)" />
          {{ t('waitlist.only_with', { name: known.name }) }}
        </label>
      }

      <fieldset class="flex flex-col gap-2">
        <legend class="mb-1 text-xs text-surface-500">{{ t('waitlist.field_days') }}</legend>
        <div class="flex flex-wrap gap-2">
          @for (day of days; track day) {
            <button
              tuiChip
              type="button"
              size="s"
              [appearance]="selectedDays().includes(day) ? 'primary' : 'neutral'"
              [attr.aria-pressed]="selectedDays().includes(day)"
              (click)="toggleDay(day)">
              {{ t('waitlist.day_short_' + day.toLowerCase()) }}
            </button>
          }
        </div>
        <p class="text-xs text-surface-400">{{ t('waitlist.days_hint') }}</p>
      </fieldset>

      <div class="grid grid-cols-2 gap-3">
        <label tuiLabel for="wlTimeFrom" class="w-full">
          <span>{{ t('waitlist.field_time_from') }}</span>
          <tui-textfield>
            <input id="wlTimeFrom" tuiInputTime [ngModel]="timeFrom()" (ngModelChange)="timeFrom.set($event)" />
          </tui-textfield>
        </label>
        <label tuiLabel for="wlTimeTo" class="w-full">
          <span>{{ t('waitlist.field_time_to') }}</span>
          <tui-textfield>
            <input id="wlTimeTo" tuiInputTime [ngModel]="timeTo()" (ngModelChange)="timeTo.set($event)" />
          </tui-textfield>
        </label>
        <label tuiLabel for="wlFrom" class="w-full">
          <span>{{ t('waitlist.field_available_from') }}</span>
          <tui-textfield>
            <input id="wlFrom" tuiInputDate [ngModel]="availableFrom()" (ngModelChange)="availableFrom.set($event)" />
            <tui-calendar *tuiDropdown />
          </tui-textfield>
        </label>
        <label tuiLabel for="wlUntil" class="w-full">
          <span>{{ t('waitlist.field_available_until') }}</span>
          <tui-textfield>
            <input id="wlUntil" tuiInputDate [ngModel]="availableUntil()" (ngModelChange)="availableUntil.set($event)" />
            <tui-calendar *tuiDropdown />
          </tui-textfield>
        </label>
      </div>

      @if (appointmentOptions().length > 0) {
        <div class="flex flex-col gap-1.5">
          <label tuiLabel for="wlAppointment" class="w-full">
            <span>{{ t('waitlist.field_appointment') }}</span>
            <tui-textfield tuiChevron [stringify]="stringifyOption" [tuiTextfieldCleaner]="false">
              <input
                id="wlAppointment"
                tuiSelect
                [ngModel]="selectedAppointment()"
                (ngModelChange)="appointmentId.set($event?.id ?? null)" />
              <tui-data-list-wrapper *tuiDropdown [items]="appointmentSelectOptions()" />
            </tui-textfield>
          </label>
          <p class="text-xs text-surface-400">{{ t('waitlist.appointment_hint') }}</p>
        </div>
      }

      <label tuiLabel for="wlNotes" class="w-full">
        <span>{{ t('waitlist.field_notes') }}</span>
        <tui-textfield>
          <textarea
            id="wlNotes"
            tuiTextarea
            [minRows]="2"
            maxlength="2000"
            [ngModel]="notes()"
            (ngModelChange)="notes.set($event ?? '')"></textarea>
        </tui-textfield>
      </label>

      @if (error()) {
        <p class="text-sm text-[color:var(--err)]" role="alert">{{ error() }}</p>
      }

      <div class="flex flex-wrap items-center gap-3 border-t border-line pt-4">
        <button tuiButton type="button" appearance="primary" [disabled]="!!blockingReason() || saving()" (click)="save()">
          {{ saving() ? t('common.loading') : (isEdit ? t('common.save') : t('waitlist.join')) }}
        </button>
        @if (blockingReason()) {
          <span class="text-xs text-surface-400">{{ t(blockingReason()) }}</span>
        }
      </div>
    </div>
  `,
})
export class WaitlistEntryDialog implements OnInit {
  private readonly waitlist = inject(WaitlistService);
  private readonly users = inject(UserTenantRoleService);
  private readonly appointmentsApi = inject(AppointmentService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  readonly context = injectContext<TuiDialogContext<WaitlistEntryDto | undefined, WaitlistEntryDialogData>>();
  readonly data = this.context.data;
  readonly isEdit = !!this.data.entry;

  protected readonly days = DAYS_OF_WEEK;

  readonly patient = signal<Option | null>(null);
  readonly patientQuery = signal('');
  readonly patientOptions = signal<Option[]>([]);
  readonly nutritionists = signal<Option[]>([]);
  readonly patientAppointments = signal<AppointmentDto[]>(this.data.activeAppointments ?? []);

  readonly nutritionistId = signal<string | null>(null);
  readonly selectedDays = signal<DayOfWeek[]>([]);
  readonly timeFrom = signal<TuiTime | null>(null);
  readonly timeTo = signal<TuiTime | null>(null);
  readonly availableFrom = signal<TuiDay | null>(null);
  readonly availableUntil = signal<TuiDay | null>(null);
  readonly appointmentId = signal<string | null>(null);
  readonly notes = signal('');

  readonly saving = signal(false);
  readonly error = signal('');

  private readonly search$ = new Subject<string>();

  readonly appointmentOptions = computed<Option[]>(() =>
    this.patientAppointments()
      .filter(a => isActiveAppointment(a))
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map(a => ({
        id: a.id,
        label: new Date(a.startTime).toLocaleString(currentDateLocale(), {
          weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
        }) + (a.nutritionistName ? ` · ${a.nutritionistName}` : ''),
      }))
  );

  /** «Cualquier nutricionista» + el staff del centro, para el `tuiSelect`. */
  readonly nutritionistOptions = computed<SelectOption[]>(() => [
    { id: null, label: this.transloco.translate('waitlist.any_nutritionist') },
    ...this.nutritionists(),
  ]);
  readonly selectedNutritionist = computed(
    () => this.nutritionistOptions().find(o => o.id === this.nutritionistId()) ?? null
  );

  /** «Ninguna» + las citas activas del paciente, para el `tuiSelect`. */
  readonly appointmentSelectOptions = computed<SelectOption[]>(() => [
    { id: null, label: this.transloco.translate('waitlist.no_appointment') },
    ...this.appointmentOptions(),
  ]);
  readonly selectedAppointment = computed(
    () => this.appointmentSelectOptions().find(o => o.id === this.appointmentId()) ?? null
  );

  protected readonly stringifyOption = (option: SelectOption): string => option.label;

  /** Clave i18n del motivo por el que no se puede guardar, o vacío. */
  readonly blockingReason = computed(() => {
    if (this.data.staff && !this.isEdit && !this.patient()) return 'waitlist.needs_patient';
    const timeFrom = timeToString(this.timeFrom());
    const timeTo = timeToString(this.timeTo());
    if (timeFrom && timeTo && timeTo <= timeFrom) return 'waitlist.needs_time_order';
    const from = dayToIso(this.availableFrom());
    const until = dayToIso(this.availableUntil());
    if (from && until && until < from) {
      return 'waitlist.needs_date_order';
    }
    return '';
  });

  ngOnInit(): void {
    const entry = this.data.entry;
    if (entry) {
      this.nutritionistId.set(entry.nutritionistId);
      this.selectedDays.set([...entry.preferredDays]);
      this.timeFrom.set(parseTime(entry.preferredTimeFrom));
      this.timeTo.set(parseTime(entry.preferredTimeTo));
      this.availableFrom.set(parseDay(entry.availableFrom));
      this.availableUntil.set(parseDay(entry.availableUntil));
      this.appointmentId.set(entry.appointmentId);
      this.notes.set(entry.notes ?? '');
      if (this.data.staff) this.loadPatientAppointments(entry.patientId);
    } else if (!this.data.staff && this.data.knownNutritionist) {
      this.nutritionistId.set(this.data.knownNutritionist.id);
    }

    if (this.data.staff) {
      this.loadNutritionists();
      this.search$
        .pipe(
          debounceTime(250),
          distinctUntilChanged(),
          switchMap(term => {
            const tenantId = this.tenantCtx.currentTenantId();
            if (!tenantId || !term.trim()) return of(null);
            return this.users.getUsersByTenantAndType(tenantId, 'PATIENT', { search: term, size: 20, enabled: true });
          }),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe(page =>
          this.patientOptions.set((page?.content ?? []).map(u => ({ id: u.id, label: `${u.firstName} ${u.lastName}`.trim() })))
        );
    }
  }

  onPatientSearch(value: string): void {
    this.patientQuery.set(value);
    this.search$.next(value ?? '');
  }

  selectPatient(option: Option): void {
    this.patient.set(option);
    this.patientOptions.set([]);
    this.appointmentId.set(null);
    this.loadPatientAppointments(option.id);
  }

  clearPatient(): void {
    this.patient.set(null);
    this.patientQuery.set('');
    this.patientAppointments.set([]);
    this.appointmentId.set(null);
  }

  toggleDay(day: DayOfWeek): void {
    this.selectedDays.update(list => (list.includes(day) ? list.filter(d => d !== day) : [...list, day]));
  }

  toggleOwnNutritionist(id: string): void {
    this.nutritionistId.update(current => (current ? null : id));
  }

  save(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || this.blockingReason() || this.saving()) return;

    const request: WaitlistEntryRequest = {
      patientId: this.data.staff ? (this.patient()?.id ?? this.data.entry?.patientId ?? null) : null,
      nutritionistId: this.nutritionistId(),
      typeId: this.data.entry?.typeId ?? null,
      appointmentId: this.appointmentId(),
      availableFrom: dayToIso(this.availableFrom()) || null,
      availableUntil: dayToIso(this.availableUntil()) || null,
      preferredDays: this.selectedDays(),
      preferredTimeFrom: timeToString(this.timeFrom()) || null,
      preferredTimeTo: timeToString(this.timeTo()) || null,
      notes: this.notes().trim() || null,
    };

    this.saving.set(true);
    this.error.set('');
    const call = this.data.entry
      ? this.waitlist.update(tenantId, this.data.entry.id, request)
      : this.waitlist.create(tenantId, request);
    call.subscribe({
      next: entry => {
        this.notify.success(this.transloco.translate(this.isEdit ? 'waitlist.updated' : 'waitlist.joined'));
        this.context.completeWith(entry);
      },
      error: err => {
        this.saving.set(false);
        this.error.set(resolveWaitlistError(err, 'waitlist.save_error', key => this.transloco.translate(key)));
      },
    });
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

  /** Staff: citas activas del paciente elegido, para «cita a adelantar». */
  private loadPatientAppointments(patientId: string): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;
    this.appointmentsApi.getByPatient(tenantId, patientId, undefined, undefined, undefined, 0, 100).subscribe({
      next: page => this.patientAppointments.set(page?.content ?? []),
      error: () => this.patientAppointments.set([]),
    });
  }
}
