/**
 * Semantic status palette — single source is the `--status-*` CSS variables in
 * `src/styles.less`. These are FIXED colors (the guide's info / ok / ink-3 / warn /
 * accent) that must NOT follow the tenant accent; the accent only drives the
 * brand, never statuses.
 */

const VAR_MAP: Record<string, string> = {
  SCHEDULED: '--status-scheduled',
  COMPLETED: '--status-completed',
  CANCELLED: '--status-cancelled',
  NO_SHOW: '--status-no-show',
  PROPOSED: '--status-proposed',
};

const FALLBACKS: Record<string, string> = {
  SCHEDULED: '#3c6e96',
  COMPLETED: '#2d7a5f',
  CANCELLED: '#6e6960',
  NO_SHOW: '#b5892c',
  PROPOSED: '#b04a06',
};

function readStatusVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#([0-9a-fA-F]{6})$/.test(v) ? v.toLowerCase() : fallback;
}

/**
 * Se leen en cada llamada, no al cargar el módulo: las variables cambian con
 * el modo oscuro y un valor cacheado dejaría las citas con los colores del
 * otro tema hasta recargar.
 */
export function statusColor(status: string): string {
  const name = VAR_MAP[status] ?? VAR_MAP['SCHEDULED'];
  return readStatusVar(name, FALLBACKS[status] ?? FALLBACKS['SCHEDULED']);
}

/** Calendar day-state colors (day backgrounds). Legend dots use the CSS vars directly. */
export const holidayColor = () => readStatusVar('--status-holiday', '#b04a3e');
export const closedColor = () => readStatusVar('--status-closed', '#6e6960');
export const activeHoursColor = () => readStatusVar('--status-active-hours', '#2d7a5f');
