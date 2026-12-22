import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  untracked,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { TuiButton, TuiCheckbox, TuiDropdown, TuiLabel, TuiTextfield, TuiInput } from '@taiga-ui/core';
import { TuiChip, TuiInputDate, TuiInputDateTime, TuiInputTime, TuiSwitch, TuiTextarea, TuiBadge } from '@taiga-ui/kit';
import { TuiDay, TuiTime } from '@taiga-ui/cdk';

import { CalendarNoteService } from '../../core/api/services/calendar-note.api';
import {
  CalendarNoteDto,
  CalendarNoteType,
  CreateCalendarNoteRequest,
  CreateCalendarNoteSeriesRequest,
  UpdateCalendarNoteRequest,
} from '../../core/api/models/calendar-note.model';
import { RecurrenceRequest } from '../../core/api/models/recurrence.model';
import { currentDateLocale } from '../../shared/utils/date';
import { RecurrenceEditor } from '../../shared/recurrence/recurrence-editor';
import {
  defaultRecurrence,
  fromIsoDate,
  recurrenceFromDto,
  remainingCount,
  toRecurrenceRequest,
  validateRecurrence,
} from '../../shared/recurrence/recurrence';
import {
  isNoteOverlapsAppointment,
  resolveCalendarNoteError,
} from '../../core/api/calendar-note-errors';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { ConfirmService, NotificationService } from '../../core/ui';
import { CALENDAR_NOTE_PALETTE, allDayRange } from '../../shared/utils/calendar-notes';
import { bindingAccess } from '../assistant/mascot/fill/descriptor';
import { MascotFillService } from '../assistant/mascot/fill/mascot-fill.service';
import { CALENDAR_NOTE_SURFACE } from '../assistant/mascot/fill/surfaces/calendar-note.surface';

import { DayTime, dayTimeToLocalInput, isoToDayTime } from '../../shared/utils/day-time';
/**
 * Opciones de aviso push.
 *
 * Se ofrecen como lista cerrada en lugar de un entero libre porque el backend
 * rechaza con `400` cualquier valor `<= 0` y el job solo corre cada 5 minutos:
 * un "7 minutos antes" sería una precisión que el sistema no puede cumplir.
 */
const REMINDER_OPTIONS: readonly { readonly minutes: number | null; readonly labelKey: string }[] = [
  { minutes: null, labelKey: 'calendar_notes.reminder_none' },
  { minutes: 10, labelKey: 'calendar_notes.reminder_10' },
  { minutes: 30, labelKey: 'calendar_notes.reminder_30' },
  { minutes: 60, labelKey: 'calendar_notes.reminder_60' },
  { minutes: 1440, labelKey: 'calendar_notes.reminder_1440' },
];

const MAX_TITLE = 255;

/**
 * Fecha de una serie en la previsualización. Igual que en las citas (P9): se
 * puede quitar o mover; una fecha movida ya no lleva solape calculado y se
 * comprueba al confirmar.
 */
interface SeriesRow {
  startTime: string;
  endTime: string;
  overlapsAppointment: boolean;
  included: boolean;
  moved: boolean;
  editing: boolean;
}

/**
 * Alta y edición de una nota de calendario.
 *
 * Es un componente normal, no un diálogo: lo incrusta `CreateEntryDialog` al
 * crear y `CalendarNoteDetailDialog` al editar, igual que `QuickScheduleWidget`
 * se reutiliza dentro y fuera de su diálogo.
 */
@Component({
  selector: 'app-calendar-note-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TuiBadge, 
    FormsModule,
    TranslocoDirective,
    TuiButton,
    TuiChip,
    TuiDropdown,
    TuiInput,
    TuiInputDate,
    TuiInputTime,
    TuiInputDateTime,
    TuiCheckbox,
    TuiLabel,
    TuiSwitch,
    TuiTextarea,
    TuiTextfield,
    RecurrenceEditor,
  ],
  templateUrl: './calendar-note-form.html',
})
export class CalendarNoteForm {
  private readonly noteService = inject(CalendarNoteService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  private readonly transloco = inject(TranslocoService);

  /** Tipo de la entrada. Lo fija el selector del diálogo que la incrusta. */
  readonly type = input.required<CalendarNoteType>();
  /** Entrada existente al editar; `null` al crear. */
  readonly note = input<CalendarNoteDto | null>(null);
  /** Fecha y hora propuestas al crear desde un hueco del calendario. */
  readonly prefilledDate = input<Date | null>(null);
  /**
   * Con `note` de una serie: edita esa entrada y las siguientes (regla
   * incluida) en lugar de solo esa.
   */
  readonly editFollowing = input(false);

  readonly saved = output<CalendarNoteDto>();

  readonly saving = signal(false);
  readonly error = signal('');

  readonly title = signal('');
  readonly description = signal('');
  readonly allDay = signal(false);
  readonly day = signal<TuiDay>(TuiDay.currentLocal());
  readonly startTime = signal<TuiTime>(new TuiTime(9, 0));
  readonly endTime = signal<TuiTime>(new TuiTime(10, 0));
  readonly reminderMinutes = signal<number | null>(null);
  readonly color = signal<string>(CALENDAR_NOTE_PALETTE[0].hex);

  protected readonly palette = CALENDAR_NOTE_PALETTE;
  protected readonly reminderOptions = REMINDER_OPTIONS;
  protected readonly maxTitle = MAX_TITLE;

  /** Editar «esta y las siguientes» de la serie de `note`. */
  readonly isFollowingMode = computed(() => this.editFollowing() && !!this.note()?.seriesId);
  /** Editar solo esta entrada. */
  readonly isEdit = computed(() => !!this.note() && !this.isFollowingMode());

  // ── Repetición (mismo modelo que las citas recurrentes) ─────────────────
  readonly repeat = signal(false);
  readonly recurrence = signal<RecurrenceRequest>(defaultRecurrence('note'));
  readonly seriesRows = signal<SeriesRow[] | null>(null);
  /** La serie sigue después de la última fecha previsualizada (un año vista). */
  readonly continuesAfter = signal(false);
  readonly previewing = signal(false);
  readonly loadingSeries = signal(false);
  private seriesIdempotencyKey = '';
  /** Inicio y regla con los que se previsualizó: se confirman los mismos. */
  private previewStart = '';
  private previewRecurrence: RecurrenceRequest | null = null;

  readonly canRepeat = computed(() => !this.isEdit() && !this.isFollowingMode());
  /** Se trabaja con una serie: al crear con «Repetir» o al editar «esta y las siguientes». */
  readonly seriesMode = computed(() => this.isFollowingMode() || (this.repeat() && this.canRepeat()));
  readonly selectedSeriesCount = computed(() => (this.seriesRows() ?? []).filter(r => r.included).length);
  readonly seriesOverlapCount = computed(() =>
    (this.seriesRows() ?? []).filter(r => r.included && r.overlapsAppointment).length
  );
  readonly isTimeBlock = computed(() => this.type() === 'TIME_BLOCK');

  /** Primera fecha de la serie: el día y la hora de inicio del formulario (medianoche si es todo el día). */
  readonly seriesStart = computed(() => {
    const start = this.day().toLocalNativeDate();
    if (!this.allDay()) start.setHours(this.startTime().hours, this.startTime().minutes, 0, 0);
    return start;
  });

  readonly recurrenceError = computed(() =>
    this.seriesMode() ? validateRecurrence(this.recurrence(), this.seriesStart(), 'note') : null
  );

  /** Texto de «la serie sigue después» bajo la lista de fechas. */
  readonly continuesAfterText = computed(() => {
    if (!this.continuesAfter()) return '';
    const rule = this.previewRecurrence;
    if (rule?.endType === 'UNTIL' && rule.until) {
      return this.transloco.translate('calendar_notes.series_continues_until', {
        date: fromIsoDate(rule.until).toLocaleDateString(currentDateLocale(), {
          day: 'numeric', month: 'short', year: 'numeric',
        }),
      });
    }
    if (rule?.endType === 'COUNT') {
      return this.transloco.translate('calendar_notes.series_continues_count', { n: rule.count });
    }
    return this.transloco.translate('calendar_notes.series_continues_forever');
  });

  /**
   * Motivo por el que no se puede guardar, o cadena vacía.
   *
   * Se muestra en el pie junto al primario (§7 de la guía: el diálogo explica
   * por qué está deshabilitado en lugar de dejarlo adivinar).
   */
  readonly blockingReason = computed(() => {
    if (!this.title().trim()) return this.transloco.translate('calendar_notes.needs_title');
    if (this.allDay()) return '';
    // Un recordatorio puntual (inicio == fin) es válido; un bloqueo de duración
    // cero lo rechaza el backend con un `400` seco, así que se corta antes.
    if (this.isTimeBlock() && this.minutesOf(this.endTime()) <= this.minutesOf(this.startTime())) {
      return this.transloco.translate('calendar_notes.needs_end_after_start');
    }
    if (!this.isTimeBlock() && this.minutesOf(this.endTime()) < this.minutesOf(this.startTime())) {
      return this.transloco.translate('calendar_notes.needs_end_after_start');
    }
    return '';
  });

  readonly canSave = computed(() => {
    if (this.blockingReason() || this.saving() || this.previewing() || this.loadingSeries()) return false;
    return !this.recurrenceError();
  });

  constructor() {
    // Mientras el formulario esté en pantalla, la mascota puede rellenarlo.
    // Es de señales, no reactivo, así que su acceso se declara a mano.
    inject(MascotFillService).register(
      CALENDAR_NOTE_SURFACE,
      bindingAccess({
        title: { get: () => this.title(), set: (value) => this.title.set(String(value ?? '')) },
        description: {
          get: () => this.description(),
          set: (value) => this.description.set(String(value ?? '')),
        },
        day: { get: () => this.day(), set: (value) => value && this.day.set(value as TuiDay) },
        startTime: {
          get: () => this.startTime(),
          set: (value) => value && this.startTime.set(value as TuiTime),
        },
        endTime: {
          get: () => this.endTime(),
          set: (value) => value && this.endTime.set(value as TuiTime),
        },
      }),
    );

    // Las fechas calculadas dependen de la fecha, las horas y el tipo: si
    // cambian, hay que volver a calcularlas.
    effect(() => {
      this.day();
      this.startTime();
      this.endTime();
      this.allDay();
      this.type();
      this.recurrence();
      untracked(() => this.clearSeries());
    });

    // Primera carga: entrada existente, hueco pulsado en el calendario, o los
    // valores por defecto. Depende de inputs, así que vive en un effect.
    effect(() => {
      const existing = this.note();
      if (existing) {
        this.hydrateFrom(existing);
        if (untracked(() => this.isFollowingMode())) untracked(() => this.loadSeriesRule(existing));
        return;
      }
      const prefilled = this.prefilledDate();
      if (prefilled) this.hydrateFromDate(prefilled);
    });
  }

  private hydrateFrom(note: CalendarNoteDto): void {
    const start = new Date(note.startTime);
    const end = new Date(note.endTime);
    this.title.set(note.title);
    this.description.set(note.description ?? '');
    this.allDay.set(note.allDay);
    this.day.set(TuiDay.fromLocalNativeDate(start));
    this.startTime.set(new TuiTime(start.getHours(), start.getMinutes()));
    this.endTime.set(new TuiTime(end.getHours(), end.getMinutes()));
    this.reminderMinutes.set(note.reminderMinutesBefore);
    const known = CALENDAR_NOTE_PALETTE.find(c => c.hex.toLowerCase() === note.color?.trim().toLowerCase());
    this.color.set(known?.hex ?? CALENDAR_NOTE_PALETTE[0].hex);
  }

  /**
   * «Esta y las siguientes»: precarga la regla de la serie. Si terminaba tras
   * N repeticiones, quedan las que no han pasado antes de esta.
   */
  private loadSeriesRule(note: CalendarNoteDto): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !note.seriesId) return;
    this.loadingSeries.set(true);
    this.noteService.getSeries(tenantId, note.seriesId).subscribe({
      next: series => {
        this.loadingSeries.set(false);
        const rule = recurrenceFromDto(series.recurrence);
        if (rule.endType === 'COUNT' && rule.count) {
          const from = new Date(note.startTime).getTime();
          const before = series.notes.filter(n => new Date(n.startTime).getTime() < from).length;
          rule.count = remainingCount(rule.count, before);
        }
        this.recurrence.set(rule);
      },
      error: err => {
        this.loadingSeries.set(false);
        this.error.set(this.resolveError(err, 'calendar_notes.update_error'));
      },
    });
  }

  private hydrateFromDate(date: Date): void {
    this.day.set(TuiDay.fromLocalNativeDate(date));
    const hours = date.getHours();
    const minutes = date.getMinutes();
    this.startTime.set(new TuiTime(hours, minutes));
    this.endTime.set(new TuiTime(Math.min(hours + 1, 23), minutes));
  }

  private minutesOf(time: TuiTime): number {
    return time.hours * 60 + time.minutes;
  }

  selectColor(hex: string): void {
    this.color.set(hex);
  }

  selectReminder(minutes: number | null): void {
    this.reminderMinutes.set(minutes);
  }

  submit(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId || !this.canSave()) return;

    const { startTime, endTime } = this.resolveRange();
    const existing = this.note();

    if (this.seriesMode()) {
      this.previewSeries(tenantId, startTime, endTime);
      return;
    }

    if (existing) {
      this.executeUpdate(tenantId, existing.id, {
        type: this.type(),
        title: this.title().trim(),
        description: this.description().trim() || null,
        startTime,
        endTime,
        allDay: this.allDay(),
        color: this.color(),
        // `null` significa "no tocar", así que quitar el aviso exige el flag.
        reminderMinutesBefore: this.reminderMinutes() ?? undefined,
        clearReminder: this.reminderMinutes() === null,
      });
      return;
    }

    this.executeCreate(tenantId, {
      type: this.type(),
      title: this.title().trim(),
      description: this.description().trim() || null,
      startTime,
      endTime,
      allDay: this.allDay(),
      color: this.color(),
      reminderMinutesBefore: this.reminderMinutes() ?? undefined,
    });
  }

  /**
   * Convierte los controles locales a UTC.
   *
   * En "todo el día" el rango se calcula desde la medianoche **local**: el
   * backend no normaliza zonas, así que enviar `00:00Z–23:59Z` desplazaría el
   * bloqueo una o dos horas y bloquearía franjas equivocadas.
   */
  private resolveRange(): { startTime: string; endTime: string } {
    const nativeDay = this.day().toLocalNativeDate();
    if (this.allDay()) return allDayRange(nativeDay);

    const start = new Date(nativeDay);
    start.setHours(this.startTime().hours, this.startTime().minutes, 0, 0);
    const end = new Date(nativeDay);
    end.setHours(this.endTime().hours, this.endTime().minutes, 0, 0);
    return { startTime: start.toISOString(), endTime: end.toISOString() };
  }

  /**
   * Crea la entrada. Si el bloqueo pisa una cita ya agendada el backend
   * responde `409`; se ofrece forzarlo con `allowOverlap`, nunca en silencio.
   */
  private executeCreate(tenantId: string, request: CreateCalendarNoteRequest, allowOverlap = false): void {
    this.saving.set(true);
    this.error.set('');

    const payload = allowOverlap ? { ...request, allowOverlap: true } : request;

    this.noteService.create(tenantId, payload).subscribe({
      next: note => {
        this.notify.success(
          this.transloco.translate('calendar_notes.create_success'),
          this.transloco.translate('common.success')
        );
        this.saving.set(false);
        this.saved.emit(note);
      },
      error: err => {
        this.saving.set(false);
        if (allowOverlap || !isNoteOverlapsAppointment(err)) {
          this.error.set(this.resolveError(err, 'calendar_notes.create_error'));
          return;
        }
        this.confirmOverlap(() => this.executeCreate(tenantId, request, true), err, 'calendar_notes.create_error');
      },
    });
  }

  private executeUpdate(
    tenantId: string,
    noteId: string,
    request: UpdateCalendarNoteRequest,
    allowOverlap = false
  ): void {
    this.saving.set(true);
    this.error.set('');

    const payload = allowOverlap ? { ...request, allowOverlap: true } : request;

    this.noteService.update(tenantId, noteId, payload).subscribe({
      next: note => {
        this.notify.success(
          this.transloco.translate('calendar_notes.update_success'),
          this.transloco.translate('common.success')
        );
        this.saving.set(false);
        this.saved.emit(note);
      },
      error: err => {
        this.saving.set(false);
        if (allowOverlap || !isNoteOverlapsAppointment(err)) {
          this.error.set(this.resolveError(err, 'calendar_notes.update_error'));
          return;
        }
        this.confirmOverlap(
          () => this.executeUpdate(tenantId, noteId, request, true),
          err,
          'calendar_notes.update_error'
        );
      },
    });
  }

  private confirmOverlap(retry: () => void, err: unknown, fallbackKey: string): void {
    this.confirm
      .confirm({
        label: this.transloco.translate('calendar_notes.overlap_confirm_title'),
        content: this.transloco.translate('calendar_notes.overlap_confirm'),
        yes: this.transloco.translate('calendar_notes.overlap_confirm_yes'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe(confirmed => {
        if (confirmed) retry();
        else this.error.set(this.resolveError(err, fallbackKey));
      });
  }

  // ── Repetición ──────────────────────────────────────────────────────────

  setRepeat(value: boolean): void {
    this.repeat.set(value);
    if (!value) this.clearSeries();
  }

  /** Cualquier cambio en el formulario invalida las fechas calculadas. */
  clearSeries(): void {
    this.seriesRows.set(null);
    this.continuesAfter.set(false);
  }

  private previewSeries(tenantId: string, startTime: string, endTime: string): void {
    const recurrence = toRecurrenceRequest(this.recurrence(), this.seriesStart());
    this.previewing.set(true);
    this.error.set('');
    this.noteService.previewSeries(tenantId, {
      type: this.type(),
      startTime,
      endTime,
      recurrence,
    }).subscribe({
      next: preview => {
        this.previewing.set(false);
        this.seriesIdempotencyKey = crypto.randomUUID();
        this.previewStart = startTime;
        this.previewRecurrence = recurrence;
        this.continuesAfter.set(preview.continuesAfter);
        this.seriesRows.set(preview.occurrences.map(o => ({
          ...o,
          included: true,
          moved: false,
          editing: false,
        })));
      },
      error: err => {
        this.previewing.set(false);
        this.error.set(this.resolveError(err, 'calendar_notes.create_error'));
      },
    });
  }

  toggleSeriesRow(index: number): void {
    this.seriesRows.update(rows => rows?.map((r, i) => i === index ? { ...r, included: !r.included } : r) ?? null);
  }

  editSeriesRow(index: number): void {
    this.seriesRows.update(rows => rows?.map((r, i) => i === index ? { ...r, editing: true } : r) ?? null);
  }

  /** Mueve una fecha conservando la duración. El solape se comprueba al confirmar. */
  moveSeriesRow(index: number, localValue: string): void {
    if (!localValue) return;
    const start = new Date(localValue);
    if (Number.isNaN(start.getTime())) return;
    this.seriesRows.update(rows => rows?.map((r, i) => {
      if (i !== index) return r;
      const duration = new Date(r.endTime).getTime() - new Date(r.startTime).getTime();
      return {
        ...r,
        startTime: start.toISOString(),
        endTime: new Date(start.getTime() + duration).toISOString(),
        overlapsAppointment: false,
        included: true,
        moved: true,
        editing: false,
      };
    }) ?? null);
  }

  private readonly seriesDayTimes = new Map<string, DayTime>();

  /**
   * Valor de `tuiInputDateTime` para una fecha de la serie. Se guarda por instante:
   * un array nuevo en cada ciclo haría que ngModel reescribiera lo que se teclea.
   */
  seriesDayTime(iso: string): DayTime {
    let value = this.seriesDayTimes.get(iso);
    if (!value) {
      value = isoToDayTime(iso);
      this.seriesDayTimes.set(iso, value);
    }
    return value;
  }

  /** Mueve la fecha en cuanto el campo tiene fecha y hora completas. */
  moveSeriesRowTo(index: number, value: DayTime | null): void {
    this.moveSeriesRow(index, dayTimeToLocalInput(value));
  }

  formatSeriesDate(iso: string): string {
    const options: Intl.DateTimeFormatOptions = this.allDay()
      ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
      : { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' };
    return new Date(iso).toLocaleString(currentDateLocale(), options);
  }

  /**
   * Crea la serie. Si algún bloqueo pisa una cita, se avisa antes en la lista
   * y el backend responde `409`; igual que con una entrada suelta, se ofrece
   * forzarlo con `allowOverlap`, nunca en silencio.
   */
  confirmSeries(allowOverlap = false): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const rows = this.seriesRows();
    const recurrence = this.previewRecurrence;
    if (!tenantId || !rows || !recurrence || this.selectedSeriesCount() < 1 || this.saving()) return;

    const request: CreateCalendarNoteSeriesRequest = {
      type: this.type(),
      title: this.title().trim(),
      description: this.description().trim() || null,
      allDay: this.allDay(),
      color: this.color(),
      reminderMinutesBefore: this.reminderMinutes() ?? undefined,
      startTime: this.previewStart,
      recurrence,
      occurrences: rows.filter(r => r.included).map(r => ({ startTime: r.startTime, endTime: r.endTime })),
      ...(allowOverlap ? { allowOverlap: true } : {}),
    };

    this.saving.set(true);
    this.error.set('');
    const existing = this.isFollowingMode() ? this.note() : null;
    const request$ = existing
      ? this.noteService.updateFollowing(tenantId, existing.id, request)
      : this.noteService.createSeries(tenantId, request, this.seriesIdempotencyKey);

    request$.subscribe({
      next: series => {
        this.saving.set(false);
        const n = request.occurrences.length;
        const key = existing
          ? 'calendar_notes.series_update_success'
          : this.isTimeBlock() ? 'calendar_notes.series_create_success_block' : 'calendar_notes.series_create_success_reminder';
        this.notify.success(this.transloco.translate(key, { n }), this.transloco.translate('common.success'));
        const first = series.notes[0] ?? existing;
        if (first) this.saved.emit(first);
      },
      error: err => {
        this.saving.set(false);
        if (allowOverlap || !isNoteOverlapsAppointment(err)) {
          this.error.set(this.resolveError(err, existing ? 'calendar_notes.update_error' : 'calendar_notes.create_error'));
          return;
        }
        // Reintento forzado: es otra petición, necesita su propia clave.
        this.confirmOverlap(() => {
          this.seriesIdempotencyKey = crypto.randomUUID();
          this.confirmSeries(true);
        }, err, 'calendar_notes.create_error');
      },
    });
  }

  private resolveError(err: unknown, fallbackKey: string): string {
    return resolveCalendarNoteError(err as { status?: number; error?: unknown }, fallbackKey, key =>
      this.transloco.translate(key)
    );
  }
}
