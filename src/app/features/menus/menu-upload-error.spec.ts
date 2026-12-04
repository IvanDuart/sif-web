import { HttpErrorResponse } from '@angular/common/http';
import { uploadErrorDetail } from './menu-upload.dialog';

function problem(status: number, detail: string, code: string): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: { status, detail, code } });
}

describe('uploadErrorDetail', () => {
  it('muestra el motivo de un 503 de la IA, que se puede reintentar', () => {
    const error = problem(503, 'El servicio de IA no está disponible ahora mismo.', 'error.ai_unavailable');
    expect(uploadErrorDetail(error)).toBe('El servicio de IA no está disponible ahora mismo.');
  });

  it('muestra el motivo de un 4xx, como la clave de Gemini rechazada', () => {
    const error = problem(422, 'Google ha rechazado la clave de API de Gemini del centro.', 'error.ai_api_key_invalid');
    expect(uploadErrorDetail(error)).toBe('Google ha rechazado la clave de API de Gemini del centro.');
  });

  it('no muestra el detalle de un 500', () => {
    expect(uploadErrorDetail(problem(500, 'Error interno', 'error.internal_server_error'))).toBeNull();
  });

  it('no muestra nada ante un corte de red', () => {
    expect(uploadErrorDetail(new HttpErrorResponse({ status: 0 }))).toBeNull();
  });
});
