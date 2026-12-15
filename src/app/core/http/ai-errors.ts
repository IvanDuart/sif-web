import { HttpErrorResponse } from '@angular/common/http';
import { problemDetailMessage } from './error.interceptor';

/**
 * Motivo del backend que merece verse cuando falla una llamada a la IA, o `null`
 * para el texto genérico de la pantalla.
 *
 * Un 4xx trae un motivo útil: la IA desactivada (`403`), la clave sin configurar o
 * rechazada por Google (`422 error.ai_api_key_not_configured` / `ai_api_key_invalid`).
 * También un `503` (`error.ai_unavailable`, `error.ai_response_invalid`), que dice
 * que Gemini falló y se puede reintentar. Un 500 o un corte de red no traen nada
 * que ayude a quien lo pidió.
 */
export function aiErrorDetail(error: HttpErrorResponse): string | null {
  const useful = (error.status >= 400 && error.status < 500) || error.status === 503;
  return useful ? problemDetailMessage(error) : null;
}
