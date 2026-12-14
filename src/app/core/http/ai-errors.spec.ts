import { HttpErrorResponse } from '@angular/common/http';
import { aiErrorDetail } from './ai-errors';

function problem(status: number, detail: string, code: string): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: { status, detail, code } });
}

describe('aiErrorDetail', () => {
  it('muestra el motivo de un 503 de la IA, que se puede reintentar', () => {
    const error = problem(503, 'El servicio de IA no está disponible ahora mismo.', 'error.ai_unavailable');
    expect(aiErrorDetail(error)).toBe('El servicio de IA no está disponible ahora mismo.');
  });

  it('muestra el motivo de un 4xx, como la clave de Gemini rechazada', () => {
    const error = problem(422, 'Google ha rechazado la clave de API de Gemini del centro.', 'error.ai_api_key_invalid');
    expect(aiErrorDetail(error)).toBe('Google ha rechazado la clave de API de Gemini del centro.');
  });

  it('muestra el motivo del 422 de un centro sin clave (antes era un 403)', () => {
    const error = problem(422, 'El centro no tiene configurada una clave de Gemini.', 'error.ai_api_key_not_configured');
    expect(aiErrorDetail(error)).toBe('El centro no tiene configurada una clave de Gemini.');
  });

  it('muestra el motivo de una respuesta ilegible de la IA', () => {
    const error = problem(503, 'La IA ha devuelto una respuesta que no se puede leer.', 'error.ai_response_invalid');
    expect(aiErrorDetail(error)).toBe('La IA ha devuelto una respuesta que no se puede leer.');
  });

  it('no muestra el detalle de un 500', () => {
    expect(aiErrorDetail(problem(500, 'Error interno', 'error.internal_server_error'))).toBeNull();
  });

  it('no muestra nada ante un corte de red', () => {
    expect(aiErrorDetail(new HttpErrorResponse({ status: 0 }))).toBeNull();
  });
});
