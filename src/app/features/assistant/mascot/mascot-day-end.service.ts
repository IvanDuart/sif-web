import { HttpContext } from '@angular/common/http';
import { DestroyRef, Injectable, inject } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import type { AppointmentDto } from '../../../core/api/models/appointment.model';
import type { TenantScheduleAssignmentDto } from '../../../core/api/models/schedule.model';
import { AppointmentService } from '../../../core/api/services/appointment.api';
import { ScheduleService } from '../../../core/api/services/schedule.api';
import { AuthService } from '../../../core/auth/auth.service';
import { IGNORE_FORBIDDEN, IGNORE_NOT_FOUND, SILENT_ERROR } from '../../../core/http/error.interceptor';
import { PermissionsService } from '../../../core/permissions/permissions.service';
import { TenantContextService } from '../../../core/tenant/tenant-context.service';
import { MascotFillService } from './fill/mascot-fill.service';
import { MascotLifeService } from './mascot-life.service';
import { MascotMoodService } from './mascot-mood.service';
import { MascotPreferencesService } from './mascot-preferences.service';
import { MascotStateService } from '../mascot-state.service';

/**
 * Al terminar la jornada del centro, si no queda nada pendiente en tu agenda,
 * la mascota saca pecho (`proud`) y te despide.
 *
 * La jornada **la define el centro** en sus horarios (Ajustes → Horarios): la
 * asignación vigente hoy dice a qué hora cierra este día de la semana, y si
 * tiene varios tramos (mañana y tarde) manda el último. Un día sin tramos, o
 * sin horario asignado, no tiene fin de jornada y no se celebra nada.
 *
 * Cuándo **no** lo dice:
 *
 * - Si queda alguna cita tuya de hoy sin cerrar (programada o propuesta): no
 *   se felicita a nadie por un día que no ha terminado, y tampoco se le riñe.
 * - Pasadas `LATE_MS` desde el cierre: abrir la aplicación a medianoche no es
 *   "acabar la jornada".
 * - Más de una vez al día, aunque haya dos pestañas.
 * - Con las celebraciones apagadas, ocupada o sin nadie delante.
 *
 * Lo que pide al backend lo pide en silencio: un horario que no se puede leer
 * o una agenda que falla dejan la celebración sin hacer, sin toasts.
 */

/** Cada cuánto se mira si toca. */
export const DAY_END_CHECK_MS = 60_000;
/** Desde el cierre, cuánto rato sigue valiendo la despedida. */
export const LATE_MS = 3 * 60 * 60_000;
export const DAY_END_NOTE_MS = 10_000;
export const DAY_END_KEY = 'mascota-fin-jornada';

/** Lo que aún cuenta como "por hacer" en la agenda. */
const PENDING: readonly AppointmentDto['status'][] = ['SCHEDULED', 'PROPOSED'];

/** `YYYY-MM-DD` en hora local: el día del centro, no el de UTC. */
export function localDay(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * A qué hora acaba la jornada del centro ese día, según la asignación de
 * horario vigente, o `null` si ese día no abre.
 */
export function dayEndFor(assignments: readonly TenantScheduleAssignmentDto[], date: Date): Date | null {
  const day = localDay(date);
  const weekday = date.getDay() === 0 ? 7 : date.getDay();
  const assignment = assignments.find(
    (entry) => entry.validFrom <= day && (!entry.validTo || day <= entry.validTo),
  );
  const ends = (assignment?.schedule.details ?? [])
    .filter((detail) => detail.dayOfWeek === weekday)
    .map((detail) => detail.endTime.substring(0, 5));
  if (!ends.length) return null;

  const [hours, minutes] = ends.sort().at(-1)!.split(':').map(Number);
  const end = new Date(date);
  end.setHours(hours, minutes, 0, 0);
  return end;
}

/** Qué decir del día, o `null` si aún queda algo pendiente. */
export function dayVerdict(appointments: readonly AppointmentDto[]): { completed: number } | null {
  if (appointments.some((appointment) => PENDING.includes(appointment.status))) return null;
  return { completed: appointments.filter((appointment) => appointment.status === 'COMPLETED').length };
}

const silently = () =>
  new HttpContext().set(SILENT_ERROR, true).set(IGNORE_FORBIDDEN, true).set(IGNORE_NOT_FOUND, true);

function readDone(): string | null {
  try {
    return window.localStorage.getItem(DAY_END_KEY);
  } catch {
    return null;
  }
}

function writeDone(day: string): void {
  try {
    window.localStorage.setItem(DAY_END_KEY, day);
  } catch {
    // Sin almacenamiento, como mucho otra pestaña lo repite.
  }
}

@Injectable({ providedIn: 'root' })
export class MascotDayEndService {
  private readonly schedules = inject(ScheduleService);
  private readonly appointments = inject(AppointmentService);
  private readonly auth = inject(AuthService);
  private readonly permissions = inject(PermissionsService);
  private readonly tenantCtx = inject(TenantContextService);
  private readonly mood = inject(MascotMoodService);
  private readonly life = inject(MascotLifeService);
  private readonly state = inject(MascotStateService);
  private readonly fill = inject(MascotFillService);
  private readonly preferences = inject(MascotPreferencesService);
  private readonly transloco = inject(TranslocoService);

  /** El horario del centro, leído una vez por día (puede cambiar de un día a otro). */
  private assignments: { day: string; list: readonly TenantScheduleAssignmentDto[] } | null = null;
  private asking = false;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.check(), DAY_END_CHECK_MS);
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  check(now = new Date()): void {
    const day = localDay(now);
    if (this.asking || readDone() === day || !this.canSpeak()) return;

    const tenantId = this.tenantCtx.currentTenantId();
    const userId = this.auth.user()?.id;
    if (!tenantId || !userId) return;

    if (this.assignments?.day !== day) {
      this.asking = true;
      this.schedules.getAssignments(tenantId, silently()).subscribe({
        next: (list) => {
          this.assignments = { day, list };
          this.asking = false;
          this.check(now);
        },
        // Sin horario legible no hay fin de jornada. No se reintenta hoy.
        error: () => {
          this.assignments = { day, list: [] };
          this.asking = false;
        },
      });
      return;
    }

    const end = dayEndFor(this.assignments.list, now);
    if (!end || now < end || now.getTime() - end.getTime() >= LATE_MS) return;

    const from = new Date(now);
    from.setHours(0, 0, 0, 0);
    const to = new Date(now);
    to.setHours(23, 59, 59, 999);

    this.asking = true;
    this.appointments
      .getByNutritionist(tenantId, userId, from.toISOString(), to.toISOString(), undefined, 0, 200, undefined, silently())
      .subscribe({
        next: (page) => {
          this.asking = false;
          // Se mira una vez: con citas pendientes hoy ya no se insiste.
          writeDone(day);
          const verdict = dayVerdict(page.content);
          if (verdict) this.celebrate(verdict.completed);
        },
        error: () => {
          this.asking = false;
          writeDone(day);
        },
      });
  }

  private celebrate(completed: number): void {
    // La respuesta pudo tardar: lo que valía al preguntar se vuelve a mirar.
    if (!this.canSpeak()) return;
    const t = (key: string, values?: Record<string, unknown>) =>
      this.transloco.translate(`assistant.day_end.${key}`, values);
    this.life.attend();
    this.mood.feel('proud');
    this.mood.say({
      title: t('title'),
      text: completed === 0 ? t('text_empty') : completed === 1 ? t('text_one') : t('text', { count: completed }),
      tone: 'celebrate',
      ms: DAY_END_NOTE_MS,
    });
  }

  private canSpeak(): boolean {
    return (
      this.state.visible() &&
      this.preferences.celebrations() &&
      (this.permissions.has('VIEW_APPOINTMENTS') || this.permissions.has('MANAGE_APPOINTMENTS')) &&
      !document.hidden &&
      !this.life.away() &&
      !this.state.open() &&
      !this.state.wardrobeOpen() &&
      !this.state.sending() &&
      this.state.pendingAction() === null &&
      !this.fill.filling() &&
      this.mood.note() === null
    );
  }
}
