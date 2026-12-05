# Petición al backend — validar el idioma por defecto del centro

> **Estado:** pendiente · **Origen:** auditoría UX/UI 2026-12 ([`P0-1`](../../frontend/ux-audit/plan-mejora-ux-ui-2026-12.md#p0-1-un-idioma-de-centro-inválido-deja-la-app-vacía-y-el-error-se-queda-guardado)) · **Prioridad:** alta.

## Problema

`default_language` (en `TenantPreferences*`, `UpdateTenantPreferencesRequest` y `TenantBrandingDto.defaultLanguage`) es un `string` libre: el backend acepta y devuelve cualquier valor. En QA, el centro **"Pruebas"** tiene `esES`.

La web solo tiene traducciones para `es` y `en`. Con `esES`:

- la web intentaba cargar `/assets/i18n/esES.json` y se quedaba **sin menú ni contenido** para todos los usuarios del centro;
- el valor se guardaba en `localStorage` y el fallo persistía en ese navegador incluso en otros centros.

El formato tampoco está acordado: la propia documentación usa `"es-ES"` en los ejemplos ([`horarios_centros.md`](../appointments/horarios_centros.md), [`menu-pdf-and-tenant-contact.md`](../menus/menu-pdf-and-tenant-contact.md)), el seed de tipos de cita solo mira si el valor "empieza por `es`" ([`appointment_types.md`](../appointments/appointment_types.md)) y el frontend esperaba `es`.

## Mitigación ya aplicada en la web (Fase 0)

`src/app/core/i18n/lang.ts` reduce cualquier variante (`es-ES`, `es_ES`, `esES`, `ES`, `es-419`) a `es`/`en`, descarta lo que no corresponde a un idioma disponible, sanea `localStorage` y configura un idioma de respaldo en Transloco. *Configuración → Personalización* muestra un valor antiguo como su idioma y, al guardar, envía siempre `es` o `en`.

La web ya no se rompe, pero **un valor inválido puede seguir entrando por otras vías** (API directa, alta de centros, datos antiguos) y llegando a otros clientes: app Flutter, PDFs, notificaciones push y seed de tipos de cita.

## Cambio solicitado

1. **Formato canónico:** código ISO 639-1 de dos letras en minúsculas (`es`, `en`), igual que `UpdateLocaleRequest.language` del usuario.
2. **Validación** en alta y edición de centro (`POST /tenants`, `PATCH …/preferences`): lista cerrada de idiomas soportados; responder `400` con `fieldErrors` sobre `default_language` en otro caso.
3. **Lectura tolerante** mientras dure la migración: si el valor guardado no es válido, devolver `es` en `TenantBrandingDto.defaultLanguage`.
4. **Migración de datos:** normalizar los valores existentes (`es-ES`/`esES` → `es`, `en-GB`/`en-US` → `en`; el resto → `es`) y documentarlo en [`history.md`](history.md).
5. **OpenAPI:** declarar el campo como `enum: [es, en]` en `api-docs.json`, para que los clientes generados lo validen.

## Cambio en el frontend tras el backend

- Mostrar el `400` de validación en *Configuración → Personalización* junto al campo de idioma.
- `normalizeLang` se mantiene como defensa ante datos antiguos.

## Criterios de aceptación

- Crear o editar un centro con `default_language: "esES"` devuelve `400`.
- `GET /tenant/{id}/branding` nunca devuelve un idioma fuera de la lista.
- El centro "Pruebas" de QA queda con `es` tras la migración.
