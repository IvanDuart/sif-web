/**
 * Consentimiento RGPD por centro (Fase 1C · C1).
 *
 * Cada centro redacta su texto, lo publica y decide si es obligatorio. Solo
 * afecta a pacientes: con `consent_required` activo y un documento publicado,
 * quien no lo haya aceptado recibe `403 CONSENT_REQUIRED` en las rutas del
 * tenant (salvo las exentas del contrato).
 */

export type ConsentDocumentStatus = 'DRAFT' | 'PUBLISHED' | 'RETIRED';

/** Documento tal y como lo devuelve `GET /consent-documents`. */
export interface ConsentDocument {
  id: string;
  version: number;
  language: string;
  title: string;
  content: string;
  status: ConsentDocumentStatus;
  publishedAt: string | null;
  publishedBy: string | null;
  createdAt: string;
}

/** Cuerpo de `POST /consent-documents` y `PUT /consent-documents/{docId}`. */
export interface ConsentDocumentRequest {
  /** Obligatorio, máx. 10. */
  language: string;
  /** Obligatorio, máx. 200. */
  title: string;
  /** Obligatorio, máx. 100000. Markdown. */
  content: string;
}

/**
 * Documento vigente que devuelve `GET /consent/current`. Es un resumen: el
 * texto completo solo llega aquí, no en el historial de aceptaciones.
 */
export interface ConsentCurrentDocument {
  id: string;
  version: number;
  title: string;
  content: string;
  language: string;
  publishedAt: string;
}

export interface ConsentCurrent {
  required: boolean;
  document: ConsentCurrentDocument | null;
  accepted: boolean;
  acceptedAt: string | null;
}

/**
 * El paciente no puede seguir hasta aceptar: el centro lo exige, hay una
 * versión publicada y no la ha aceptado.
 */
export function mustAcceptConsent(current: ConsentCurrent | null | undefined): boolean {
  return !!current && current.required && !!current.document && !current.accepted;
}

/** Una aceptación (o su revocación) de un paciente. */
export interface PatientConsent {
  id: string;
  userId: string;
  consentDocumentId: string;
  version: number;
  acceptedAt: string;
  ip: string;
  userAgent: string;
  revokedAt: string | null;
}

/** Estado derivado de `GET /users/{userId}/consents` (el más reciente manda). */
export type PatientConsentState = 'ACCEPTED' | 'REVOKED' | 'PENDING';

/**
 * El backend devuelve el historial más reciente primero; una revocación es una
 * fila más. Sin ninguna fila el paciente está pendiente.
 *
 * Si se conoce el documento vigente del centro, una aceptación de otra versión
 * también cuenta como pendiente: publicar obliga a aceptar de nuevo.
 */
export function patientConsentState(
  consents: readonly PatientConsent[],
  currentDocumentId?: string | null
): PatientConsentState {
  const latest = consents[0];
  if (!latest) return 'PENDING';
  if (latest.revokedAt) return 'REVOKED';
  if (currentDocumentId && latest.consentDocumentId !== currentDocumentId) return 'PENDING';
  return 'ACCEPTED';
}

/** Código del `409` al aceptar una versión que ya no es la vigente. */
export const CONSENT_VERSION_OUTDATED_CODE = 'error.consent_version_outdated';

/** Código del `403` con el que se bloquea a un paciente sin consentimiento. */
export const CONSENT_REQUIRED_CODE = 'CONSENT_REQUIRED';
