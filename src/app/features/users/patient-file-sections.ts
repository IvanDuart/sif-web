/**
 * Secciones de la ficha del paciente.
 *
 * La ficha tenía hasta doce pestañas en una sola fila: a 1440 px ya se
 * cortaban sin aviso y en móvil cabían dos y media. Se agrupan por la tarea
 * que se hace en consulta, y dentro de cada sección quedan sus pestañas.
 * Lo que se pinta en cada pestaña no cambia: sigue dependiendo sólo del id de
 * la pestaña activa.
 */

export type PatientFileGroupId = 'summary' | 'tracking' | 'plan' | 'adherence' | 'admin';

export interface PatientFileTab {
  id: string;
  label: string;
  defaultValue?: string;
  icon: string;
}

export interface PatientFileSection {
  id: PatientFileGroupId;
  label: string;
  icon: string;
  tabs: PatientFileTab[];
}

const GROUPS: readonly { id: PatientFileGroupId; label: string; icon: string; tabIds: readonly string[] }[] = [
  { id: 'summary', label: 'users.section_summary', icon: 'fa-solid fa-user', tabIds: ['profile', 'patient_profile'] },
  {
    id: 'tracking',
    label: 'users.section_tracking',
    icon: 'fa-solid fa-chart-line',
    tabIds: ['measurements', 'body_composition', 'water'],
  },
  { id: 'plan', label: 'users.section_plan', icon: 'fa-solid fa-utensils', tabIds: ['menus', 'fixed_guidelines'] },
  { id: 'adherence', label: 'users.section_adherence', icon: 'fa-solid fa-clipboard-check', tabIds: ['diary', 'patient_events'] },
  {
    id: 'admin',
    label: 'users.section_admin',
    icon: 'fa-solid fa-folder-open',
    tabIds: ['appointments', 'consent', 'forms'],
  },
];

/**
 * Reparte las pestañas visibles (ya filtradas por permisos) en secciones.
 * Las secciones sin pestañas desaparecen; una pestaña que no esté en ningún
 * grupo cae en «Resumen» para no perderse.
 */
export function groupPatientTabs(tabs: readonly PatientFileTab[]): PatientFileSection[] {
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const placed = new Set<string>();
  const sections = GROUPS.map((group) => {
    const own = group.tabIds.flatMap((id) => {
      const tab = byId.get(id);
      if (!tab) return [];
      placed.add(id);
      return [tab];
    });
    return { id: group.id, label: group.label, icon: group.icon, tabs: own };
  });
  const orphans = tabs.filter((tab) => !placed.has(tab.id));
  sections[0].tabs.push(...orphans);
  return sections.filter((section) => section.tabs.length > 0);
}

/** La sección que contiene esa pestaña. */
export function sectionOf(sections: readonly PatientFileSection[], tabId: string): PatientFileSection | undefined {
  return sections.find((section) => section.tabs.some((tab) => tab.id === tabId));
}

const STORAGE_KEY = 'patient-file-tab';
/** Pacientes recordados: suficiente para una jornada de consulta. */
const REMEMBERED = 40;

/** Última pestaña abierta en la ficha de ese paciente, si se recuerda. */
export function rememberedTab(patientId: string, storage: Storage | undefined = safeStorage()): string | null {
  return readMap(storage)[patientId] ?? null;
}

/** Recuerda la pestaña abierta en la ficha de ese paciente. */
export function rememberTab(patientId: string, tabId: string, storage: Storage | undefined = safeStorage()): void {
  if (!storage || !patientId) return;
  const map = readMap(storage);
  delete map[patientId];
  map[patientId] = tabId;
  // El orden de inserción es el de uso: se olvidan los más antiguos.
  const entries = Object.entries(map).slice(-REMEMBERED);
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Almacenamiento lleno o bloqueado: recordar es un extra.
  }
}

function readMap(storage: Storage | undefined): Record<string, string> {
  if (!storage) return {};
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}
