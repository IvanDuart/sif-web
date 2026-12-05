/**
 * Retira la pantalla de arranque estática de `index.html` (`#app-boot`).
 * Idempotente: puede llamarse desde varios sitios sin efecto la segunda vez.
 */
export function hideBootSplash(doc: Document = document): void {
  const win = doc.defaultView as (Window & { __appBootSlowTimer?: number }) | null;
  if (win?.__appBootSlowTimer !== undefined) {
    win.clearTimeout(win.__appBootSlowTimer);
    win.__appBootSlowTimer = undefined;
  }

  const splash = doc.getElementById('app-boot');
  if (!splash || splash.classList.contains('is-done')) return;

  const reducedMotion = win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  if (reducedMotion) {
    splash.remove();
    return;
  }
  splash.classList.add('is-done');
  splash.addEventListener('transitionend', () => splash.remove(), { once: true });
  // Por si la transición no llega a dispararse (pestaña en segundo plano).
  win?.setTimeout(() => splash.remove(), 400);
}
