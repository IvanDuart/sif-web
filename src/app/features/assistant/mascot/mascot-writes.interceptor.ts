import { HttpInterceptorFn } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { tap } from 'rxjs';

/**
 * Lo único que la mascota necesita saber de lo que pasa en la aplicación: que
 * alguien ha guardado algo, y dónde.
 *
 * Lo escuchan tres:
 *
 * - Los **hitos**, que ni miran el camino: cualquier escritura puede haber
 *   estrenado una primera vez, y quien lo calcula es el backend.
 * - Los **tips**, que sí lo miran: lo que se acaba de hacer a mano puede ser
 *   algo que ella sabe hacer, y entonces merece la pena decirlo.
 * - Las **reacciones**, que miran camino y cuerpo: una cita completada la
 *   alegra, una medición nueva la apunta. Sólo un gesto, sin nota.
 *
 * Que vivan aquí y no en cada pantalla evita cablear una llamada en quince
 * sitios y, sobre todo, evita que la primera cita creada a mano no se entere
 * nadie porque a esa pantalla se le olvidó avisar.
 *
 * Quién escucha vive en `mascot-writes.handler`, que se carga con la primera
 * escritura: así la mascota no entra en el bundle inicial. Los avisos se
 * encadenan sobre la misma promesa, de modo que llegan en orden.
 */

/** Lo que cuenta como escribir. */
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];

/**
 * Lo de la propia mascota no cuenta, y no es por ahorrar: marcar un hito como
 * celebrado es un `POST`, así que contarlo haría que celebrar provocara otra
 * lectura, y esa otra celebración, y así. Sus escrituras de verdad —las que
 * confirma la persona— ya avisan ellas mismas desde `MascotStateService`.
 *
 * Ojo: esto **no** cubre lo que ella rellena y la persona guarda, que sale por
 * el endpoint normal y llega aquí como cualquier otra escritura. De eso se
 * encarga el silencio de `MascotTipsService` tras usarla.
 */
const OWN = '/assistant/';

export const mascotWritesInterceptor: HttpInterceptorFn = (request, next) => {
  if (!WRITES.includes(request.method) || request.url.includes(OWN)) return next(request);

  const injector = inject(Injector);
  const handler = import('./mascot-writes.handler');
  return next(request).pipe(
    tap({
      next: (event) => void handler.then((h) => h.onWriteEvent(injector, request, event)),
      error: () => void handler.then((h) => h.onWriteError(injector)),
    }),
  );
};
