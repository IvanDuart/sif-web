import { Injectable, signal } from '@angular/core';

/** Cómo acabó una escritura. */
export interface WriteOutcome {
  ok: boolean;
  status: number;
}

/**
 * Cómo acabó la escritura que provocó la herramienta en curso.
 *
 * Es lo que permite a `save_` decir si se guardó **de verdad**, en vez de
 * deducirlo de que el diálogo se cerrara: los ajustes del centro guardan sin
 * cerrarse, y un guardado que el servidor rechaza tampoco cierra nada.
 *
 * Vive en su propio servicio, y no dentro de `ToolRunnerService`, porque lo
 * escribe el interceptor y lo lee el despacho de herramientas: tenerlo en el
 * runner cerraría un círculo de inyección (runner → registro → pantalla →
 * runner).
 */
@Injectable({ providedIn: 'root' })
export class WriteWatchService {
  readonly last = signal<WriteOutcome | null>(null);
  /**
   * Escrituras salidas y sin respuesta todavía. Es lo que distingue «el botón no
   * mandó nada» (el formulario tenía errores) de «mandó algo y aún no ha vuelto».
   */
  readonly inFlight = signal(0);
  /**
   * La herramienta en curso. La escribe `ToolRunnerService` (que la expone como
   * `running`); vive aquí para que el interceptor no arrastre el runner, y con
   * él toda la mascota, al bundle inicial.
   */
  readonly running = signal<{ name: string; callId: string; sessionId: string } | null>(null);

  /** Empieza a vigilar de cero: lo de la herramienta anterior no cuenta. */
  reset(): void {
    this.last.set(null);
  }
}
