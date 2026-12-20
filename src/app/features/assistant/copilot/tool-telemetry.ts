import { isDevMode } from '@angular/core';

import type { ToolResult } from './client-tool.model';

/**
 * Adónde va el resultado de cada herramienta de cliente (`copilotTelemetry`
 * de alkimia).
 *
 * Los errores de la mascota casi nunca hacen ruido: un formulario que ya no
 * estaba, un fragmento que no aparece en el texto, un control tapado por un
 * diálogo. El modelo lo encaja y sigue, y sin contarlos nadie ve que se está
 * equivocando. El destino se enchufa desde fuera: en desarrollo, la consola;
 * en producción, nada hasta que alguien conecte un exportador.
 */
export interface ToolOutcome {
  tool: string;
  ok: boolean;
  /** El `reason` con que contestó, si falló (`surface_gone`, `covered_by_dialog`…). */
  reason?: string;
  ms: number;
}

export type TelemetrySink = (outcome: ToolOutcome) => void;

const devConsole: TelemetrySink = (outcome) => {
  console.info('[nuti]', outcome.tool, outcome.ok ? 'ok' : `fallo:${outcome.reason ?? '?'}`, `${outcome.ms}ms`);
};

let sink: TelemetrySink | null | undefined;

function current(): TelemetrySink | null {
  // Se decide la primera vez y no al cargar el módulo: `isDevMode()` no es
  // fiable antes de que arranque la aplicación.
  if (sink === undefined) sink = isDevMode() ? devConsole : null;
  return sink;
}

/** Cambia el destino; `null` lo apaga. */
export function setToolTelemetrySink(next: TelemetrySink | null): void {
  sink = next;
}

/** Cómo acabó, leído del resultado: `ok` y, si falló, su `reason`. */
export function outcomeOf(result: ToolResult): Pick<ToolOutcome, 'ok' | 'reason'> {
  if (result.ok) return { ok: true };
  return { ok: false, reason: typeof result.reason === 'string' ? result.reason : 'failed' };
}

export function recordToolOutcome(outcome: ToolOutcome): void {
  try {
    current()?.(outcome);
  } catch {
    // Un exportador roto no puede romper una herramienta.
  }
}
