import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { injectContext } from '@taiga-ui/polymorpheus';
import { TuiButton, type TuiDialogContext } from '@taiga-ui/core';
import { TuiBadge } from '@taiga-ui/kit';

import { CalendarNoteForm } from './calendar-note-form';
import { CalendarNoteDto } from '../../core/api/models/calendar-note.model';
import { CalendarNoteService } from '../../core/api/services/calendar-note.api';
import { resolveCalendarNoteError } from '../../core/api/calendar-note-errors';
import { TenantContextService } from '../../core/tenant/tenant-context.service';
import { ConfirmService, NotificationService } from '../../core/ui';
import { PermissionsService } from '../../core/permissions/permissions.service';
import { isPointInTime, noteColor } from '../../shared/utils/calendar-notes';
import { currentDateLocale } from '../../shared/utils/date';
import { describeRecurrence, recurrenceFromDto } from '../../shared/recurrence/recurrence';

/** Formato natural en español de España: `2 nov 2026`. */
function formatDay(date: Date): string {
  return date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatHour(date: Date): string {
  return date.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

/** `true` si la agenda debe recargarse (se editó o se eliminó). */
export type CalendarNoteDetailResult = boolean;

export interface CalendarNoteDetailData {
  note: CalendarNoteDto;
}

/**
 * Detalle de una nota, con edición en el sitio y borrado.
 *
 * El borrado es **físico** en backend, así que va siempre tras confirmación y
 * el texto dice que no hay vuelta atrás, en lugar de ofrecer un "deshacer" que
 * no podría devolver la misma entrada.
 */
@Component({
  selector: 'app-calendar-note-detail-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, TuiButton, TuiBadge, CalendarNoteForm],
  template: `
    <div *transloco="let t" class="flex flex-col gap-4">
      @if (editing()) {
        <app-calendar-note-form
          [type]="note().type"
          [note]="note()"
          [editFollowing]="editing() === 'FOLLOWING'"
          (saved)="onSaved()" />
      } @else {
        <div class="flex flex-col gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <span
              class="inline-block size-2.5 rounded-[3px]"
              [style.background]="color()"
              aria-hidden="true"></span>
            <span tuiBadge appearance="neutral">
              {{ note().type === 'TIME_BLOCK' ? t('calendar_notes.type_time_block') : t('calendar_notes.type_reminder') }}
            </span>
            @if (note().allDay) {
              <span tuiBadge appearance="neutral">{{ t('calendar_notes.all_day_badge') }}</span>
            }
            @if (note().seriesId) {
              <span tuiBadge appearance="neutral">
                <i class="fa-solid fa-repeat mr-1" aria-hidden="true"></i>{{ t('calendar_notes.series_badge') }}
              </span>
            }
          </div>

          <p class="text-[13px] tabular-nums text-surface-600 dark:text-surface-300">
            <i class="fa-regular fa-clock mr-1.5" aria-hidden="true"></i>{{ when() }}
          </p>

          @if (seriesSummary()) {
            <p class="text-[13px] text-surface-600 dark:text-surface-300">
              <i class="fa-solid fa-repeat mr-1.5" aria-hidden="true"></i>{{ seriesSummary() }}
            </p>
          }

          @if (note().description) {
            <p class="whitespace-pre-line text-sm text-surface-700 dark:text-surface-200">
              {{ note().description }}
            </p>
          }

          @if (note().reminderMinutesBefore) {
            <p class="text-xs text-surface-400">
              <i class="fa-regular fa-bell mr-1.5" aria-hidden="true"></i>
              {{ t('calendar_notes.reminder_set', { minutes: note().reminderMinutesBefore }) }}
            </p>
          }

          <p class="text-xs leading-snug text-surface-400">
            {{ note().type === 'TIME_BLOCK'
              ? t('calendar_notes.time_block_notice')
              : t('calendar_notes.reminder_no_block_notice') }}
          </p>

          @if (error()) {
            <p class="text-sm text-[color:var(--err)]" role="alert">{{ error() }}</p>
          }

          @if (canManage() && choosingScope()) {
            <div class="flex flex-col gap-2 border-t border-line pt-4" role="group" [attr.aria-label]="t('recurrence.scope_question')">
              <p class="text-sm text-surface-600 dark:text-surface-300">{{ t('calendar_notes.series_scope_hint') }}</p>
              <div class="flex flex-wrap items-center gap-3">
                <button tuiButton type="button" appearance="secondary" size="m" (click)="editing.set('THIS')">
                  {{ t('recurrence.scope_this') }}
                </button>
                <button tuiButton type="button" appearance="primary" size="m" (click)="editing.set('FOLLOWING')">
                  <i class="fa-solid fa-forward mr-1.5" aria-hidden="true"></i>{{ t('recurrence.scope_following') }}
                </button>
                <button tuiButton type="button" appearance="flat" size="m" (click)="choosingScope.set(false)">
                  {{ t('common.cancel') }}
                </button>
              </div>
            </div>
          } @else if (canManage()) {
            <div class="flex flex-wrap items-center gap-3 border-t border-line pt-4">
              <button tuiButton type="button" appearance="primary" size="m" (click)="startEdit()">
                {{ t('common.edit') }}
              </button>
              <button
                tuiButton
                type="button"
                appearance="flat-destructive"
                size="m"
                [disabled]="deleting()"
                (click)="remove()">
                {{ note().seriesId ? t('calendar_notes.series_delete_this') : t('common.delete') }}
              </button>
              @if (note().seriesId) {
                <button
                  tuiButton
                  type="button"
                  appearance="flat-destructive"
                  size="m"
                  [disabled]="deleting()"
                  (click)="removeFollowing()">
                  {{ t('calendar_notes.series_delete_following') }}
                </button>
              }
            </div>
          }
        </div>
      }
    </div>
  `,
})
export class CalendarNoteDetailDialog implements OnInit {
  private readonly noteService = inject(CalendarNoteService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly notify = inject(NotificationService);
  private readonly confirm = inject(ConfirmService);
  private readonly transloco = inject(TranslocoService);
  private readonly permissions = inject(PermissionsService);

  readonly context = injectContext<TuiDialogContext<CalendarNoteDetailResult, CalendarNoteDetailData>>();

  /** Qué se edita: solo esta entrada o esta y las siguientes de su serie. */
  readonly editing = signal<'THIS' | 'FOLLOWING' | null>(null);
  /** Entrada de una serie: antes de editar se pregunta el alcance. */
  readonly choosingScope = signal(false);
  /** Resumen legible de la regla de la serie. */
  readonly seriesSummary = signal<string | null>(null);
  readonly deleting = signal(false);
  readonly error = signal('');

  readonly canManage = computed(() => this.permissions.has('MANAGE_CALENDAR_NOTES'));

  ngOnInit(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    const seriesId = this.note().seriesId;
    if (!tenantId || !seriesId || !this.canManage()) return;
    this.noteService.getSeries(tenantId, seriesId).subscribe({
      next: series => {
        if (!series.recurrence) return;
        this.seriesSummary.set(describeRecurrence(
          recurrenceFromDto(series.recurrence),
          new Date(series.firstStart),
          (key, params) => this.transloco.translate(key, params),
          currentDateLocale()
        ));
      },
      // Sin resumen el detalle sigue sirviendo.
      error: () => this.seriesSummary.set(null),
    });
  }

  startEdit(): void {
    if (this.note().seriesId) this.choosingScope.set(true);
    else this.editing.set('THIS');
  }

  note(): CalendarNoteDto {
    return this.context.data.note;
  }

  color(): string {
    return noteColor(this.note());
  }

  /**
   * Fecha legible de la entrada.
   *
   * Tres formas distintas, porque son tres cosas distintas: un recordatorio
   * puntual es un instante, un rango de "todo el día" son días completos (y
   * puede abarcar varios: unas vacaciones), y el resto es una franja horaria.
   */
  when(): string {
    const note = this.note();
    const start = new Date(note.startTime);
    const end = new Date(note.endTime);
    const startDate = formatDay(start);

    if (note.allDay) {
      // El fin es la medianoche del día siguiente, exclusiva: se retrocede un
      // milisegundo para no anunciar un día de más.
      const lastDay = new Date(end.getTime() - 1);
      return lastDay.toDateString() === start.toDateString()
        ? startDate
        : `${startDate} – ${formatDay(lastDay)}`;
    }

    if (isPointInTime(note)) return `${startDate}, ${formatHour(start)}`;

    return start.toDateString() === end.toDateString()
      ? `${startDate}, ${formatHour(start)} – ${formatHour(end)}`
      : `${startDate}, ${formatHour(start)} – ${formatDay(end)}, ${formatHour(end)}`;
  }

  onSaved(): void {
    this.context.completeWith(true);
  }

  /** Borra esta entrada y las siguientes de su serie. Las anteriores se quedan. */
  removeFollowing(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.confirm
      .confirm({
        label: this.transloco.translate('calendar_notes.series_delete_following'),
        content: this.transloco.translate('calendar_notes.series_delete_following_confirm'),
        yes: this.transloco.translate('common.delete'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe(confirmed => {
        if (!confirmed) return;
        this.deleting.set(true);
        this.noteService.deleteFollowing(tenantId, this.note().id).subscribe({
          next: ({ deleted }) => {
            this.notify.success(
              this.transloco.translate('calendar_notes.series_delete_following_success', { n: deleted }),
              this.transloco.translate('common.success')
            );
            this.context.completeWith(true);
          },
          error: err => {
            this.deleting.set(false);
            this.error.set(
              resolveCalendarNoteError(err, 'calendar_notes.delete_error', key => this.transloco.translate(key))
            );
          },
        });
      });
  }

  remove(): void {
    const tenantId = this.tenantCtx.currentTenantId();
    if (!tenantId) return;

    this.confirm
      .confirm({
        label: this.transloco.translate('calendar_notes.delete_confirm_title'),
        content: this.transloco.translate(
          this.note().type === 'TIME_BLOCK'
            ? 'calendar_notes.delete_confirm_block'
            : 'calendar_notes.delete_confirm'
        ),
        yes: this.transloco.translate('common.delete'),
        no: this.transloco.translate('common.cancel'),
      })
      .subscribe(confirmed => {
        if (!confirmed) return;
        this.deleting.set(true);
        this.noteService.delete(tenantId, this.note().id).subscribe({
          next: () => {
            this.notify.success(
              this.transloco.translate('calendar_notes.delete_success'),
              this.transloco.translate('common.success')
            );
            this.context.completeWith(true);
          },
          error: err => {
            this.deleting.set(false);
            this.error.set(
              resolveCalendarNoteError(err, 'calendar_notes.delete_error', key => this.transloco.translate(key))
            );
          },
        });
      });
  }
}
