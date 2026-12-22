import { HttpEventType, type HttpEvent, type HttpRequest } from '@angular/common/http';
import { type Injector } from '@angular/core';

import { HandsOnService } from '../copilot/hands-on.service';
import { MascotMilestonesService } from './mascot-milestones.service';
import { MascotReactionsService } from './mascot-reactions.service';
import { MascotTipsService } from './mascot-tips.service';

/**
 * Lo que hace `mascotWritesInterceptor` con cada escritura. Va en su propio
 * módulo para cargarse aparte (ver el interceptor).
 */
export function onWriteEvent(injector: Injector, request: HttpRequest<unknown>, event: HttpEvent<unknown>): void {
  if (event.type !== HttpEventType.Response) return;
  injector.get(HandsOnService).noticeWrite(event.ok, { method: request.method, url: request.url, response: event.body });
  // Solo lo que acabó bien: un guardado que falló no estrenó nada, y
  // ofrecerse a repetir lo que no llegó a pasar es peor que callarse.
  if (!event.ok) return;
  injector.get(MascotMilestonesService).scheduleRefresh();
  injector.get(MascotTipsService).noticeWrite(request.method, request.url);
  injector.get(MascotReactionsService).noticeWrite(request.method, request.url, request.body);
}

/**
 * El Guardar que pulsó la persona sobre un formulario de Nuti: lo que falló
 * también hay que saberlo, para no darlo por guardado.
 */
export function onWriteError(injector: Injector): void {
  injector.get(HandsOnService).noticeWrite(false);
}
