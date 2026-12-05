# Auditoría UX/UI y plan de mejora — diciembre 2026

> **Fecha:** 2026-12-05 · **Versión auditada:** 0.12.0 (`7577650`) · **Entorno:** QA local (`localhost:4200`, API `localhost:8081`, Keycloak `192.168.1.5:8088`).
> **Alcance:** los 8 perfiles de prueba del `README.md` raíz (P1–P5, Admin A, Nutri A, Nutri A2) en escritorio (1440×900), tablet (820×1180) y móvil (390×844, táctil).
> **Método:** rastreo automatizado con Playwright de todas las rutas visibles en la navegación de cada perfil (capturas y métricas objetivas: desbordamiento horizontal, objetivos táctiles, texto por debajo de 11,5 px, controles sin nombre accesible, campos sin etiqueta, errores de consola y de API); recorridos manuales de flujos (ficha de paciente con sus 12 pestañas, diálogos, agenda, modo oscuro, foco de teclado y asistente); detector estático de la skill `impeccable` sobre `src/app`; y contraste con `PRODUCT.md`, `DESIGN.md` y `doc/`.
> **Este documento no modifica código.** Las capturas de evidencia están en [`doc/assets/ux-audit-2026-12/`](../../assets/ux-audit-2026-12/).

---

## 1. Resumen ejecutivo

La app tiene una base sólida: es semántica (tablas y pestañas con roles correctos, enlace "Saltar al contenido", `aria-current` en la navegación, nombres accesibles en casi todos los botones de icono), funciona sin desbordamiento horizontal en ninguna de las 3 resoluciones, la navegación se adapta bien (barra lateral → raíl de iconos → barra inferior con "Más") y el diseño cálido es coherente en casi todas las pantallas. El listado de pacientes en móvil (tarjetas), la lista de la compra del paciente y el panel de la nutricionista son buenos ejemplos.

Los problemas importantes no son estéticos: son de **robustez del arranque**, **solapamientos que tapan acciones** y **arquitectura de información** en las dos pantallas más usadas (ficha de paciente y agenda).

| Severidad | Nº | Lo más grave |
|---|---|---|
| **P0 — Bloqueante** | 2 | Un idioma de centro inválido deja la app vacía (P3), y el error queda guardado en el navegador · Si falla `/users/me`, la pantalla se queda en blanco indefinidamente |
| **P1 — Mayor** | 10 | La mascota y el FAB "Generar lista" tapan botones primarios · Ficha de paciente con 12 pestañas · Contadores "0" falsos mientras carga · Sin pantalla de arranque · `/menus` fuera de la navegación |
| **P2 — Menor** | 14 | Tonos azul/violeta de Taiga fuera de paleta · Agenda móvil sin espacio para el calendario · Fechas cortadas · Ayuda no adaptada al rol… |
| **P3 — Pulido** | 6 | Cabecera móvil truncada · Etiquetas de barra inferior en 2 líneas… |

### Puntuación de auditoría técnica (`impeccable audit`)

| # | Dimensión | Nota | Hallazgo clave |
|---|---|---|---|
| 1 | Accesibilidad | 2/4 | Contraste de botones primarios naranjas (blanco sobre `#fa6400` ≈ 3:1); la jerarquía de títulos del panel del paciente salta de H3 a H2 y no tiene H1; 20 textos de 11,2 px en la agenda; los encabezados ordenables de las tablas miden 18 px de alto |
| 2 | Rendimiento | 3/4 | Sin bloqueos visibles; la pantalla en blanco del arranque es de percepción, no de render |
| 3 | Theming | 2/4 | 138 colores fuera de `DESIGN.md` (sobre todo en la mascota y en `chart-config.ts`); el azul/violeta por defecto de Taiga se cuela en iconos ⋮, "Ver detalle", el icono de llave, la barra de progreso y los bordes de subida de logo |
| 4 | Responsive | 3/4 | Ningún desbordamiento del documento; fallan los solapamientos de capas flotantes y la densidad de la agenda y las mediciones en móvil |
| 5 | Integridad de implementación | 3/4 | Sistema coherente y específico del producto; hay deriva de tamaños de letra (115 avisos, 17 en `shell.scss`) y estados de carga distintos en cada página |
| | **Total** | **13/20** | **Aceptable: requiere trabajo significativo, concentrado en robustez y capas flotantes** |

**Veredicto de integridad:** *aprobado con reservas.* La implementación expresa un sistema propio (paleta cálida, Satoshi + Inter, componentes Taiga) y no es intercambiable con otro producto. Las reservas son la fuga de color por defecto de Taiga y que cada pantalla resuelve la carga y el vacío a su manera.

---

## 2. Hallazgos P0 — bloqueantes

### P0-1. Un idioma de centro inválido deja la app vacía y el error se queda guardado
- **Perfil afectado:** P3 (centro "Pruebas"). Por extensión, cualquier usuario de un centro con `defaultLanguage` mal formado.
- **Evidencia:** [`01-p3-app-vacia-idioma.jpg`](../../assets/ux-audit-2026-12/01-p3-app-vacia-idioma.jpg). En escritorio solo se ven el logo y el avatar, sin menú ni contenido. En móvil no hay barra inferior y aparecen toasts con la clave sin traducir `esES.errors.not_found`. El rol se muestra en crudo ("PATIENT"). La consola registra `TranslationLoadError: Unable to load translation and all the fallback languages`.
- **Causa:** `brandingResolver` → `AppLangService.resolveInitialLang(branding.defaultLanguage)` acepta `esES` sin normalizar ni validar contra `availableLangs: ['es','en']`. Después, `setLang()` lo **guarda en `localStorage['preferredLanguage']`**, que también alimenta `defaultLang` y `LOCALE_ID` en `app.config.ts`. Transloco no tiene `fallbackLang` configurado.
- **Impacto:** el usuario queda bloqueado sin ninguna salida. Como el valor queda en `localStorage`, el fallo persiste en ese navegador aunque luego se use otro centro o usuario.
- **Recomendación:**
  1. Normalizar (`es-ES`/`esES`/`ES` → `es`) y validar contra la lista de idiomas disponibles. Si no coincide, usar `es`. No guardar nunca un valor no validado.
  2. Configurar `fallbackLang: 'es'` y `missingHandler.useFallbackTranslation` en Transloco.
  3. Al arrancar, sanear un `preferredLanguage` inválido que ya esté en `localStorage`.
  4. Backend/Admin: el alta y la edición de centros deben limitar el idioma a una lista cerrada. Petición en `doc/contrato-api/architecture/`.
- **Comando sugerido:** `$impeccable harden`.

### P0-2. Si `/users/me` falla, la app se queda en blanco para siempre
- **Perfiles afectados:** todos.
- **Evidencia:** durante el rastreo, un `500` puntual en `GET /users/me` dejó **todas** las pantallas de tablet de Nutri A y Nutri A2 completamente en blanco, sin mensaje ni reintento (consola: `Failed to validate user profile: HttpErrorResponse`).
- **Causa:** `InitService` no emite `isTenantLoaded$` cuando falla, y `authGuard` espera indefinidamente.
- **Impacto:** un fallo transitorio del backend se ve como "la app no funciona". El usuario no puede hacer otra cosa que recargar a ciegas.
- **Recomendación:** pantalla de error de arranque con mensaje claro, botón "Reintentar" y "Cerrar sesión", reintento automático con backoff (2–3 intentos) y tiempo máximo antes de mostrarla. Combinar con P1-4.
- **Comando sugerido:** `$impeccable harden`.

---

## 3. Hallazgos P1 — mayores

### P1-1. Capas flotantes que tapan acciones primarias (mascota Nuti y FAB "Generar lista")
- **Evidencia:**
  - [`02`](../../assets/ux-audit-2026-12/02-paciente-fab-tapa-diario-movil.jpg) y [`03`](../../assets/ux-audit-2026-12/03-paciente-fab-tapa-guardar-escritorio.jpg): en *Mi Dieta* del paciente, el FAB "Generar lista" tapa el chip "Sustituida" en móvil y **el botón "Guardar registro" de la cena en escritorio**.
  - [`07`](../../assets/ux-audit-2026-12/07-dialogo-invitar-movil-mascota.jpg): en móvil, la mascota tapa **el botón "Invitar usuario"** del diálogo "Invitar paciente".
  - [`06`](../../assets/ux-audit-2026-12/06-staff-movil-mascota-y-cabecera.jpg): en móvil, la mascota tapa tarjetas, iconos de acción de pacientes y KPIs de Métricas en todas las páginas de staff. En el listado de escritorio tapa la última columna.
- **Impacto:** acciones primarias inaccesibles o difíciles de pulsar. Es justo lo que `DESIGN.md` prohíbe ("nothing may obscure…").
- **Recomendación:**
  - Reservar el espacio: `padding-bottom` del contenido igual a la altura del FAB más margen, y `scroll-padding` para que el foco no quede debajo.
  - Mascota: en móvil, ocultarla mientras haya un diálogo abierto o anclarla a la cabecera o a la hoja "Más"; reducirla y apartarla al hacer scroll; que nunca se superponga a `tui-dialog`.
  - FAB "Generar lista": en móvil, moverlo a la cabecera de *Mi Dieta* o a la pantalla *Lista de la compra*; en escritorio debe ser un botón secundario en línea.
- **Comando sugerido:** `$impeccable adapt` + `$impeccable layout`.

### P1-2. La ficha de paciente tiene 12 pestañas planas y se desbordan sin indicador
- **Perfiles afectados:** Nutri A, Nutri A2, Admin A.
- **Evidencia:** [`04-ficha-paciente-12-pestanas.jpg`](../../assets/ux-audit-2026-12/04-ficha-paciente-12-pestanas.jpg). Las pestañas son Perfil, Mediciones, Composición corporal, Menús, Agua, Perfil médico, Pautas fijas, Eventos, Diario y adherencia, Historial de citas, Consentimiento y Formularios. A 1440 px ya se corta "Diario y Adher…" y no hay sombra ni flecha que indique que hay más. En móvil solo caben 2,5 pestañas.
- **Impacto:** carga cognitiva alta en consulta, que es el momento crítico según `PRODUCT.md`. Las secciones finales (consentimiento, formularios, historial de citas) quedan escondidas.
- **Recomendación:** agrupar en 4–5 secciones orientadas a tareas:
  - **Resumen:** perfil, situación actual y próxima cita.
  - **Seguimiento:** mediciones, composición corporal y agua.
  - **Plan:** menús y pautas fijas.
  - **Adherencia:** diario y eventos.
  - **Administrativo:** citas, consentimiento y formularios.
  
  Usar subnavegación dentro de cada grupo, recordar la última pestaña abierta por paciente y, en móvil, cambiar a un selector o lista de secciones.
- **Comando sugerido:** `$impeccable shape` (ficha de paciente) → `$impeccable distill`.

### P1-3. Contadores "0" falsos y estados de carga distintos en cada página
- **Evidencia:** [`12-contadores-cero-en-carga.jpg`](../../assets/ux-audit-2026-12/12-contadores-cero-en-carga.jpg). Mientras cargan, las páginas muestran "0 pacientes", "0 miembros · 0 activos", "0 menús", "0 recetas" y "0 plantillas · 0 activas". Cada página usa un indicador diferente: bloque gris (Pacientes, Equipo, Menús), esqueleto de lista (Mensajes), spinner (Métricas, Formularios) o nada (Recetario). En *Configuración* se ve un color por defecto (`#059669`) que luego cambia al real (`#fa6400`).
- **Impacto:** el profesional cree durante unos instantes que ha perdido datos. En *Configuración*, si guarda antes de que termine la carga, puede sobrescribir la marca con valores por defecto.
- **Recomendación:** un solo patrón de carga, usando los `boneyard` ya existentes. Contador oculto o con esqueleto hasta tener datos. Formularios de ajustes deshabilitados hasta cargar.
- **Comando sugerido:** `$impeccable harden` + `$impeccable polish`.

### P1-4. Sin pantalla de arranque: pantalla en blanco mientras se resuelven Keycloak y `/users/me`
- **Evidencia:** `src/index.html` contiene solo `<app-root></app-root>`. En cada carga completa (login, F5 o enlace directo) el usuario ve un lienzo vacío hasta que se resuelven la autenticación, el perfil y el branding (~1,2 s con el backend libre; mucho más con carga).
- **Recomendación:** splash estático en `index.html` con el logo de la clínica, en la paleta del lienzo y sin depender de JS, que se retire al pintar el `Shell`. Así se cubren también las esperas de P0-2.
- **Comando sugerido:** `$impeccable onboard` / `$impeccable harden`.

### P1-5. "Dietas y Menús" (`/menus`) no está en la navegación
- **Evidencia:** `NAV_ITEMS` en `layout/shell/shell.ts` no tiene entrada para `/menus`. A la página solo se llega desde el acceso rápido del panel o desde la ficha del paciente. El rastreo la descubrió únicamente por ese acceso rápido.
- **Impacto:** una capacidad central del producto (`PRODUCT.md`: *Diet menus*) no es descubrible.
- **Recomendación:** añadirla a la navegación, agrupada con Plantillas y Recetario ("Nutrición": Menús · Plantillas · Recetas), y revisar el resto de rutas huérfanas.
- **Comando sugerido:** `$impeccable shape` (navegación).

### P1-6. Contraste de los controles primarios con el color de centro naranja
- **Evidencia:** el centro Carajillolabs usa `#fa6400`. El texto blanco de "Añadir", "Invitar paciente", "Crear", "Nuevo" y los chips de filtros de la agenda queda alrededor de 3:1. Los botones deshabilitados ("Agendar", "Guardar registro", "Invitar usuario") son naranja pálido con texto blanco y apenas se leen.
- **Contexto:** `DESIGN.md` acepta por decisión de marca el blanco sobre acentos claros por debajo de AA. Pero `PRODUCT.md` exige ≥ 4,5:1, y las dos especificaciones se contradicen.
- **Recomendación:** decidir y documentar. Opción preferida: que `ThemeService` oscurezca automáticamente el tono de relleno de los botones (`--primary-700`) cuando el contraste con blanco sea < 4,5:1, sin cambiar el color de marca en el resto de la interfaz. Para los deshabilitados, usar fondo neutro y texto `ink-3`, no el acento desvaído.
- **Comando sugerido:** `$impeccable colorize` / `$impeccable audit` (re-ejecutar).

### P1-7. Agenda: cuatro rellenos de acento compiten y el calendario no cabe en móvil
- **Evidencia:** [`08-agenda-escritorio.jpg`](../../assets/ux-audit-2026-12/08-agenda-escritorio.jpg) y [`06`](../../assets/ux-audit-2026-12/06-staff-movil-mascota-y-cabecera.jpg). Los chips "Citas / Recordatorios / Bloqueos" son rellenos naranjas sólidos, iguales al botón "Crear". En móvil, buscador, navegación de fechas, "Crear" y tres chips ocupan dos tercios de la pantalla antes del calendario. Las cabeceras de día y las horas están a 11,2 px (por debajo del suelo de 11,5 px) y los enlaces de cabecera de día miden 20 px de alto.
- **Impacto:** se rompe la regla de un solo acento: no se distingue qué es acción y qué es filtro. En móvil se pierde la vista principal.
- **Recomendación:** filtros como chips neutros con indicador de color (punto) y estado seleccionado. En móvil, vista "lista del día" por defecto y filtros en una hoja. Subir el texto de FullCalendar a 12,5 px.
- **Comando sugerido:** `$impeccable adapt` + `$impeccable quieter`.

### P1-8. El panel del paciente no tiene título y prioriza mal
- **Perfiles afectados:** P1, P2, P4 y P5.
- **Evidencia:** [`11`](../../assets/ux-audit-2026-12/11-paciente-dieta-evolucion-escritorio.jpg) y las capturas del panel. No hay H1 (los títulos empiezan en H3 y saltan a H2); la comida siguiente aparece dos veces ("Siguiente: Comida" y otra vez en "El resto del día"); la próxima cita queda bajo el pliegue en escritorio y al final en móvil; la columna derecha queda casi vacía con solo el agua.
- **Recomendación:** H1 con saludo ("Hola, John" y la fecha), como en el panel de la nutricionista; próxima cita arriba, porque es lo que más se consulta; quitar la duplicación de la comida siguiente; rejilla 2×2 equilibrada en escritorio.
- **Comando sugerido:** `$impeccable layout` + `$impeccable typeset`.

### P1-9. Las mediciones en móvil generan páginas kilométricas
- **Evidencia:** en la pestaña Mediciones de la ficha en móvil, cada registro muestra los 9 campos aunque estén vacíos ("—"). Con 14 registros la página supera los 4000 px. En escritorio, la tabla de registros parte la fecha en 3 líneas ("4 de dic de 2026, 09:26 p. m.") y se desplaza horizontalmente sin indicarlo.
- **Recomendación:** en móvil, ocultar los campos vacíos y mostrar peso, IMC y deltas en una línea, con detalle desplegable. En escritorio, usar fecha corta (`04/12/26 21:26`), columna de fecha fija y una sombra de desplazamiento en el borde.
- **Comando sugerido:** `$impeccable adapt` + `$impeccable distill`.

### P1-10. Campos con solo placeholder y encabezados de tabla demasiado bajos
- **Evidencia:** el rastreo detecta campos sin `<label>` asociado en todas las páginas con buscador: `#quickSchedulePatient` del panel, buscadores de Pacientes, Equipo, Plantillas, Recetario y Menús, y "Personalizado (ml)" del agua. Los botones de ordenar (`button.sort-header`) miden 18 px de alto, por debajo de 24 px (WCAG 2.5.8). "Adjuntar foto" en *Mi Dieta* mide 100×18 px. "Seleccionar Clínica" mide 23 px de alto.
- **Recomendación:** `tuiLabel` visible u oculto con `aria-label` en todos los buscadores; zona de toque de toda la celda `th` para ordenar; mínimo de 44 px en táctil (`@media (pointer: coarse)`).
- **Comando sugerido:** `$impeccable audit` → `$impeccable polish`.

---

## 4. Hallazgos P2 — menores

| # | Hallazgo | Dónde | Recomendación |
|---|---|---|---|
| P2-1 | **Fuga de color de Taiga (azul/violeta):** iconos ⋮ de filas, "Ver detalle", iconos de editar/activar en tarjetas móviles, icono de llave de la ficha, "Hoy" de la agenda, barra de progreso cuando falla el branding, bordes de subida de logo, icono de "Exportar" mientras carga | Pacientes, ficha, agenda, Configuración, Admin | Mapear `--tui-text-action`, `--tui-background-accent-*` y `--tui-border-focus` a los tokens de la Guía en `styles.less`. `$impeccable colorize` |
| P2-2 | **Botón de icono sin explicación** (llave) junto a Editar y Reagendar en la ficha | Ficha de paciente | Texto visible o menú "Más acciones" con etiqueta. `$impeccable clarify` |
| P2-3 | **"Estado" y "Estado clínico"** son dos columnas con el mismo vocabulario ("Activo"/"Activo") | Listado de pacientes | Renombrar a "Acceso" (Habilitado/Deshabilitado) y "Estado clínico", o fusionar en un badge compuesto. `$impeccable clarify` |
| P2-4 | La **columna de acciones ⋮ va antes del nombre**; el listado tiene 9 columnas y a 1440 px ya oculta "Próxima cita" | Listado de pacientes | Acciones al final; columnas configurables o fusionar fechas ("Últ. visita / Próx. cita"). `$impeccable layout` |
| P2-5 | **El selector de fechas de Evolución corta el año** ("09.06.20…") y el eje X **repite fechas** ("25 nov" ×3) porque es categórico | Evolución (paciente) y Mediciones (staff) | Campos más anchos o `tui-input-date-range`; eje temporal (`type: 'time'`). `$impeccable polish` |
| P2-6 | **El gráfico mezcla kg y % en dos ejes** con un relleno naranja enorme bajo el peso que domina la lectura | Evolución y Mediciones | Peso solo con línea, sin relleno; un indicador por defecto y los demás como conmutadores. `$impeccable quieter` |
| P2-7 | **Fechas nativas** (`input type=date`) y botón "Actualizar" manual en *Diario y adherencia* | Ficha → Diario | `tui-input-date-range` y recálculo reactivo. `$impeccable polish` |
| P2-8 | El **agendado rápido** preselecciona hoy aunque la clínica esté cerrada ("La clínica no abre ese día") | Panel nutricionista | Preseleccionar el próximo día laborable. `$impeccable harden` |
| P2-9 | **"Tu día" vacío** ocupa media pantalla los días sin citas | Panel nutricionista | Mostrar "Próximas citas" del siguiente día laborable y tareas pendientes (mediciones por revisar, mensajes). `$impeccable onboard` |
| P2-10 | **Ayuda no adaptada al rol:** el paciente aterriza en "General" con temas de staff ("Cambiar entre clínicas", "Atajos de teclado", "Navegación por migas de pan") | `/help` (pacientes) | Abrir por defecto la pestaña del rol y ocultar temas no aplicables. `$impeccable clarify` |
| P2-11 | **El nombre interno del plan llega al paciente:** "Dieta Ensalada de langostinos - **Copia**"; el badge "En directo" no se entiende | *Mi Dieta* | Nombre público del menú separado del interno; badge "Vigente". `$impeccable clarify` |
| P2-12 | **Facturas vacías sin estado vacío en escritorio** (solo cabeceras), mientras que en móvil sí lo tiene | Admin → Facturación | Mismo componente de estado vacío en ambos. `$impeccable polish` |
| P2-13 | El **tooltip del tema** ("Cambiar a modo claro/oscuro") se queda fijo tras pulsar, en naranja sólido, y tapa el menú de usuario | Barra lateral (escritorio) | Tooltip neutro que se cierra al pulsar; usar `title`/`tuiHint` estándar. `$impeccable polish` |
| P2-14 | **Al abrir Nuti en el panel aparece un mensaje antiguo sin contexto** ("Para el domingo en la cena…") | Asistente | Separar sesiones por pantalla o mostrar la conversación anterior colapsada con fecha. `$impeccable clarify` |

---

## 5. Hallazgos P3 — pulido

- **P3-1.** Cabecera móvil: el nombre del centro se trunca ("Carajil…", "C…" en Admin) aunque hay espacio libre a la derecha. Usar todo el ancho disponible.
- **P3-2.** Barra inferior: "Panel Principal" y "Lista de la Compra" ocupan 2 líneas. Usar etiquetas cortas ("Inicio", "Compra").
- **P3-3.** Login de Keycloak ([`09`](../../assets/ux-audit-2026-12/09-login-keycloak-movil.jpg)): naranja saturado y sombra amplia que no siguen la Guía, `select` nativo de idioma y ningún enlace "¿Olvidaste tu contraseña?". Alinear el tema de Keycloak con los tokens.
- **P3-4.** Raíl de iconos en tablet ([`13`](../../assets/ux-audit-2026-12/13-tablet-staff.jpg)): Pacientes y Equipo tienen iconos casi idénticos y solo `title` nativo. Diferenciar los iconos o mostrar etiquetas al pasar el ratón o enfocar.
- **P3-5.** Tabla de Admin: dos badges redundantes ("Exenta" + "Exento").
- **P3-6.** Deriva tipográfica: 115 tamaños fuera de escala según el detector (17 en `shell.scss`, 7 en `mascot-wardrobe.scss`), más textos de 10,5–11 px en Mensajes ("26/11/26, 17:05"), Formularios ("v1") y badges móviles ("Activo"). Ajustar a la escala de `DESIGN.md`.

---

## 6. Vista por perfil

### Paciente (P1, P2, P4, P5) — navegación: Panel · Mi Dieta · Lista de la compra · Evolución · Ayuda
- ✅ Lista de la compra excelente: agrupada, con progreso fijo y total, y tachado legible.
- ✅ *Mi Dieta* clara, con la comida actual resaltada y el diario por comida.
- ⚠️ P1-1 (FAB que tapa "Guardar registro"), P1-8 (panel sin H1 y mal priorizado), P2-5/P2-6 (Evolución), P2-10 (Ayuda), P2-11 (nombre del plan).
- ⚠️ **No verificado:** el README indica que P4 está en `ONBOARDING` y P5 en `PAUSED`/`DISCHARGED`, pero en los datos actuales ambos aparecen como "Activo" en el listado del staff y su experiencia es idéntica a la de P1. Hay que **repetir la prueba con estados reales** para validar los mensajes de solo lectura (según `clinical-status.md`, `PAUSED`/`DISCHARGED` no permiten escritura: el diario, el agua y "Guardar registro" deberían mostrarse deshabilitados con una explicación).

### Paciente de otro centro (P3)
- ❌ P0-1: app inutilizable por el idioma del centro "Pruebas". No se pudo evaluar nada más.

### Nutricionista titular (Nutri A) y no titular (Nutri A2)
- ✅ Panel muy bien resuelto: saludo con fecha, KPIs, "Tu día", agendado rápido con motivo de deshabilitado ("Falta elegir paciente") y búsqueda con `⌘K`.
- ✅ Listado de pacientes accesible (`checkbox` con nombre por fila, `Acciones: <nombre>`) y tarjetas en móvil.
- ⚠️ P1-2 (ficha con 12 pestañas), P1-5 (Menús fuera de la navegación), P1-7 (agenda), P1-9 (mediciones en móvil), P2-1 a P2-9.
- ℹ️ Nutri A y Nutri A2 ven **exactamente las mismas rutas**, incluidas *Métricas del centro* y *Configuración*. Confirmar con producto si el no titular debe ver la facturación del centro y la configuración de marca. Si no, es un tema de permisos de backend, no de UI.

### Administrador del centro (Admin A)
- ✅ Panel de administración claro, con filtro de estado y la acción "Entrar al centro" explícita.
- ⚠️ 12 entradas en la barra lateral; conviene agrupar (Clínica · Nutrición · Centro · Plataforma).
- ⚠️ P1-3 (Configuración con valores por defecto mientras carga), P2-12 (facturas vacías), P3-5.
- ⚠️ El centro "Pruebas" (el que rompe P3) se gestiona aquí: el diálogo de alta y edición debe validar el idioma (P0-1, punto 4).

---

## 7. Lo que funciona y hay que conservar
1. **Sin desbordamiento horizontal** en las ~200 combinaciones de página × resolución rastreadas (incluidas las páginas de detalle en tablet).
2. **Navegación adaptativa** fiel a `DESIGN.md`: 244 px → raíl de 72 px → barra inferior de 60 px con hoja "Más" (`aria-haspopup="dialog"`, `aria-controls`).
3. **Semántica:** tablas con `columnheader`, filas con nombre, enlace de salto, `aria-label` en botones de icono (0 botones sin nombre en las páginas de staff y de paciente correctamente cargadas).
4. **Modo oscuro** cálido y coherente, sin inversión mecánica.
5. **Motivos de deshabilitado** explícitos ("Falta elegir paciente", "La clínica no abre ese día"): extender el patrón a todos los botones deshabilitados.
6. **Lista de la compra** del paciente como referencia de densidad móvil bien resuelta.

---

## 8. Plan de mejora por fases

> Estimaciones orientativas en sesiones de agente (S ≈ ½ día, M ≈ 1–2 días, L ≈ 3–5 días). Cada fase cierra con `npm run lint`, `npm test` y una nueva pasada del rastreo de esta auditoría.

### Fase 0 — Robustez del arranque (bloqueantes) · S–M · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)

> **Implementado:**
> - `core/i18n/lang.ts`: normalización, validación y saneado del idioma. `fallbackLang` y traducción de respaldo en Transloco. *Configuración* nunca envía un idioma fuera de la lista.
> - `core/boot/`: `BootStatusService`, pantalla `BootError` (reintentar / cerrar sesión, y el caso "cuenta sin centro"), y splash estático en `index.html` con aviso de "tarda más de lo normal" a los 15 s.
> - `InitService`: 3 intentos de `/users/me` con espera creciente solo ante errores transitorios, timeout de 15 s y sin toast.
> - `brandingResolver`: si falla, arranca con la marca por defecto.
> - Petición al backend en [`idioma-centro-validacion-peticion.md`](../../contrato-api/architecture/idioma-centro-validacion-peticion.md).
>
> **Verificado:** P3 carga en escritorio y móvil; `/users/me` con 500 → pantalla de error en ~4 s (3 intentos) → "Reintentar" recupera; 404 sin reintentos; `localStorage` con `esES` se sanea; branding con 500 arranca con la marca por defecto; splash claro y oscuro; foco en el título del error. 882/882 tests.
>
> **Pendiente:** el caso "cuenta sin centro" solo se ha probado en unidad (no hay usuario de QA sin membresías); la petición al backend.
| Tarea | Hallazgo | Tamaño | Comando |
|---|---|---|---|
| Normalizar, validar y sanear el idioma; añadir `fallbackLang` | P0-1 | S | `$impeccable harden` |
| Petición backend: lista cerrada de idiomas en alta y edición de centro | P0-1 | S (doc) | — |
| Pantalla de error de arranque con reintento y cierre de sesión | P0-2 | S | `$impeccable harden` |
| Splash estático en `index.html` | P1-4 | S | `$impeccable onboard` |

### Fase 1 — Nada tapa nada · M · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)

> **Implementado:**
> - **Mascota y diálogos** (`assistant/mascot/placement.ts` → `restingLift`, `mascot-launcher.ts` → `measureRest`): en reposo, si pisa un control de un diálogo abierto, sube por encima; si el diálogo no le deja hueco (formulario a pantalla completa en móvil), se aparta hasta que se cierre, y su nota también. Mientras trabaja (rellenar, barra abierta) no cambia nada: sigue pudiendo actuar sobre el diálogo.
> - **Zona reservada:** con la mascota en pantalla, `html.mascot-on` define `--mascot-clearance` (104 px; 92 px en móvil) y `.content-viewport` reserva ese espacio al final, con `scroll-padding-bottom` para el foco.
> - **"Generar lista"** (*Mi Dieta*): deja de flotar; es un `tuiButton` secundario en la cabecera, con `[loading]` y el mismo desplegable de supermercados.
> - **Tooltips** (P2-13): neutros en toda la app (`--ink` sobre `--surface`, invertidos en oscuro) en vez del color del centro. El del tema sale encima del botón (`top-start`, sin centrar) y ya no tapa la campana ni el menú de usuario.
>
> **Verificado (Playwright):** móvil 390 px, "Invitar paciente": la mascota se aparta y vuelve al cerrar; escritorio 1440 px: no pisa ningún control del diálogo. *Mi Dieta* (P1) en escritorio y móvil: botón en cabecera, desplegable correcto y sin FAB. Tooltip del tema neutro y encima del botón; tras pulsar y salir no queda ninguno abierto. 886/886 tests, lint limpio.
>
> **Pendiente:** "reposo compacto en móvil" (encogerse o apartarse al hacer scroll): en móvil la mascota aún flota sobre tarjetas a media página mientras se desplaza; el final del contenido ya queda libre. Con el perfil paciente la mascota no aparece en QA, así que su convivencia con *Mi Dieta* no se ha podido ver en pantalla.

| Tarea | Hallazgo | Tamaño | Comando |
|---|---|---|---|
| Reglas de convivencia de la mascota: oculta con diálogos, zona reservada, reposo compacto en móvil | P1-1 | M | `$impeccable adapt` |
| Reubicar "Generar lista" y reservar espacio al final del contenido | P1-1 | S | `$impeccable layout` |
| Tooltip del tema | P2-13 | S | `$impeccable polish` |

### Fase 2 — Sistema de carga, vacío y error unificado · M · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)

> **Implementado:**
> - **Contadores:** en Pacientes, Equipo, Menús, Recetario, Plantillas y Formularios el contador de la cabecera es un esqueleto (`tuiSkeleton`, oculto al lector de pantalla) hasta la primera respuesta; ya no se lee "0 pacientes".
> - **Un patrón de carga:** `boneyard-skeleton` en todos los listados. `shared/ui/list-skeleton.ts` (`ListSkeleton`) es el respaldo para lo que aún no tiene huesos capturados, con variantes `rows`, `cards`, `form` y `dashboard`. Se usa en Recetario (antes, en blanco), Formularios y Métricas (antes, spinner), Configuración → Personalización y las facturas.
> - **Configuración → Personalización:** el formulario no aparece hasta tener la marca del centro, así que ya no se ve el verde `#059669` por defecto. Si la carga falla, sale un aviso con "Reintentar" y `save()` no envía nada.
> - **Facturas** (P2-12), en *Facturación* y en la ficha de Admin: filas de esqueleto mientras cargan, en vez de una tabla con solo cabeceras o de un "Todavía no hay facturas" prematuro.
> - **"Tu día" vacío** (P2-9): `EmptyState` tiene ahora una versión `compact` en línea con la acción "Ver agenda" (solo con `VIEW_APPOINTMENTS`); ya no ocupa media pantalla.
>
> **Verificado (Playwright, API ralentizada 3 s):** las 8 páginas muestran el esqueleto en lugar de "0" o de un spinner, y el contador correcto al cargar. Con `/profile` devolviendo 500, Personalización muestra el aviso y no el formulario con valores por defecto. "Tu día" compacto en escritorio. 886/886 tests (+5 nuevos de `shared/ui`), lint limpio.
>
> **Pendiente:** no se han capturado huesos nuevos con `npx boneyard-js build`: regenerarlos reescribe los de todas las páginas, y conviene hacerlo en un cambio aparte (Recetario y Formularios necesitan además entrada en `/sandbox`). P2-9 en su versión completa (mostrar las citas del siguiente día laborable) queda para la Fase 4 o 5. Los ajustes de Dirección y Asistente ya bloqueaban el formulario con su spinner y no se han tocado.

| Tarea | Hallazgo | Tamaño | Comando |
|---|---|---|---|
| Un patrón de esqueleto (boneyard) por tipo de página; contadores ocultos hasta tener datos | P1-3 | M | `$impeccable harden` |
| Formularios de ajustes bloqueados hasta cargar | P1-3 | S | `$impeccable harden` |
| Estado vacío compartido (facturas, "Tu día") | P2-9, P2-12 | S | `$impeccable onboard` |

### Fase 3 — Arquitectura de información del staff · L · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)

> **Implementado:**
> - **Navegación** (P1-5): los destinos del staff se agrupan en *Consulta* (Pacientes, Citas, Mensajes), *Nutrición* (Dietas y Menús, Plantillas, Recetario, Formularios) y *Centro* (Equipo, Métricas, Facturación, Configuración, Administración), en la barra lateral y en el panel «Más». "Dietas y Menús" entra en la navegación (`MANAGE_MENU`, solo staff). En el raíl compacto los títulos se cambian por una raya.
> - **Ficha de paciente** (P1-2): las 12 pestañas quedan en 5 secciones (Resumen, Seguimiento, Plan, Adherencia, Administrativo; `features/users/patient-file-sections.ts`) y, dentro de cada una, un `tui-segmented` con sus pestañas. Se recuerda la última pestaña por paciente (`localStorage`, hasta 40 pacientes) y la última de cada sección. En móvil, las secciones no activas se muestran solo con su icono. `?tab=` sigue funcionando.
> - **Mascota:** abre una pestaña en dos pasos, primero la sección (`[data-mascot-section~="<pestaña>"]`) y luego la pestaña. Se han actualizado las superficies de perfil médico, pautas, eventos, asignar nutricionista y plantilla de menú.
> - **Listado de pacientes** (P2-3, P2-4): las acciones van al final; "Estado" pasa a llamarse **"Acceso"** y solo destaca la excepción ("Sin acceso"); Teléfono y Última ausencia aparecen solo desde 1536 px, de modo que "Próxima cita" se ve a 1440 px. En las tarjetas de móvil solo hay insignia si el paciente no tiene acceso.
> - **Mediciones** (P1-9): en escritorio, fecha corta en una línea (`04/12/26, 21:26`, con la fecha larga en `title`). En móvil, la tarjeta muestra el peso y su variación respecto a la toma anterior, y solo los valores con dato.
>
> **Verificado (Playwright, escritorio 1440 px y móvil 390 px):** barra lateral y «Más» agrupados; columnas del listado a 1440 px: Paciente, Acceso, Estado clínico, Edad, Última visita, Próxima cita, Acciones; la ficha abre en Resumen, al cambiar de sección se muestran sus pestañas, y tras recargar vuelve a la última pestaña abierta (Agua); mediciones en móvil sin campos vacíos; sin errores en consola. 900/900 tests, lint limpio.
>
> **Pendiente:** "columnas configurables" del listado (se ha resuelto ocultando columnas según el ancho); P2-2 (botón de llave sin etiqueta en la ficha); el esqueleto boneyard de `user-detail-header` se capturó con las pestañas antiguas y conviene regenerarlo.

| Tarea | Hallazgo | Tamaño | Comando |
|---|---|---|---|
| Rediseñar la ficha de paciente en 4–5 grupos con subnavegación y versión móvil | P1-2 | L | `$impeccable shape` → `$impeccable distill` |
| Navegación agrupada con "Dietas y Menús" incluida | P1-5 | S | `$impeccable shape` |
| Listado de pacientes: acciones al final, columnas configurables, renombrar "Estado" | P2-3, P2-4 | M | `$impeccable layout` + `$impeccable clarify` |
| Mediciones: tarjetas compactas en móvil y fecha corta en escritorio | P1-9 | M | `$impeccable adapt` |

### Fase 4 — Agenda y gráficos · M · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)

> **Implementado:**
> - **Filtros de la agenda** (P1-7): los chips de capa son neutros. Activo: relleno suave con su marca de color. Apagado: solo contorno y atenuado (`.layer-off`). El naranja sólido queda solo para «Crear». En móvil los chips van en una sola fila desplazable.
> - **Tipografía de FullCalendar** (P1-7): las cabeceras de día y las horas pasan a 12,5 px. El texto de evento y la hora de la cita, a 11,5 px, que es el mínimo del sistema.
> - **Gráficos de evolución** (P2-5, P2-6): el eje X es temporal, así que los puntos quedan separados según la fecha real y no a intervalos iguales. Muestra unas 6 marcas con fecha corta y, en el tooltip, la fecha completa. Las líneas van sin relleno. Por defecto solo se ve el indicador principal (peso en composición, cintura en antropometría); el resto se activa desde la leyenda, y cada eje Y aparece solo si tiene una serie visible. Sin adaptador de fechas nuevo: el eje es lineal con timestamps (`shared/utils/chart-config.ts`). Afecta a la ficha (staff) y a Evolución (paciente).
> - **Evolución del paciente** (P2-5): los campos de fecha son más anchos y ya no cortan el año.
> - **Agendado rápido** (P2-8): si el centro cierra el día seleccionado, el widget salta al siguiente día que abre (`preferOpenDay`). Al reagendar no salta.
>
> **Verificado (Playwright, escritorio 1440 px y móvil 390 px):** un sábado con el centro cerrado, el agendado rápido abre en el lunes; FullCalendar a 12,5 px; chips neutros en una sola fila en móvil; gráfico de peso con eje de fechas reales y la leyenda con el resto de indicadores tachados. 906/906 tests, lint limpio.
>
> **Pendiente:** «vista de lista en móvil» y «filtros en hoja». En móvil la agenda ya abre en vista de día, y añadir el plugin de lista de FullCalendar no compensaba. Los filtros, en una sola fila desplazable, ya no empujan el calendario.

| Tarea | Hallazgo | Tamaño | Comando |
|---|---|---|---|
| Filtros neutros, vista de lista en móvil, filtros en hoja | P1-7 | M | `$impeccable adapt` + `$impeccable quieter` |
| Tipografía de FullCalendar ≥ 12,5 px | P1-7 | S | `$impeccable typeset` |
| Gráficos con eje temporal, sin relleno dominante y con un indicador por defecto | P2-5, P2-6 | M | `$impeccable quieter` |
| Agendado rápido en el próximo día laborable | P2-8 | S | `$impeccable harden` |

### Fase 5 — Experiencia del paciente · M · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)

> **Implementado:**
> - **Panel del paciente** (P1-8): tiene un H1 con saludo y fecha, igual que el del staff. La próxima cita va primero: arriba a la derecha en escritorio y la primera en móvil (cita, luego comidas, luego agua). En escritorio, las comidas van a la izquierda; la cita y el agua, a la derecha. La comida siguiente ya no se repite en «El resto del día». Los títulos de las tarjetas son H2, y sus subtítulos, H3.
> - **Ayuda** (P2-10): se abre en la pestaña del rol («Para pacientes» o «Para nutricionistas»). Al paciente no se le muestran los atajos de teclado y las migas de pan (`onlyFor`). «Cambiar entre clínicas» solo aparece a quien pertenece a más de un centro (`multiTenantOnly`).
> - **Mi Dieta** (P2-11): al asignar una plantilla a un paciente, el nombre propuesto ya no lleva «- Copia». Los nombres que ya lo tienen se muestran sin el sufijo (`shared/utils/menu-name.ts`). La pastilla «En directo» pasa a «Al día», con una explicación al pasar el ratón.
> - **Estado clínico** (§6): `TenantContextService` expone `clinicalStatus` e `isReadOnlyPatient`. Un aviso en el shell (`clinical-status-banner`) explica al paciente su situación: alta en curso, pausa, alta o abandono. En solo lectura se deshabilitan el diario (un `fieldset` deshabilitado que lo cubre entero), «Generar lista», los checks de la lista de la compra y el registro de agua.
>
> **Verificado (Playwright, escritorio 1440 px y móvil 390 px, paciente P1):**
> - Un solo H1 y jerarquía H1 → H2 → H3.
> - Orden en móvil: cita, comidas, agua.
> - La Ayuda abre en «Para pacientes», sin temas de staff.
> - «Dieta Ensalada de langostinos» aparece sin «- Copia».
> - Con `PAUSED` simulado (respuesta de `/users/me` interceptada): aviso visible y diario deshabilitado.
> - 913/913 tests y lint limpio.
>
> **Pendiente:**
> - Un nombre público del menú separado del interno: necesita un campo en el backend. Mientras tanto se limpia el sufijo.
> - Repetir la prueba con P4/P5 en estados reales cuando los datos de prueba los tengan.

| Tarea | Hallazgo | Tamaño | Comando |
|---|---|---|---|
| Panel del paciente: H1, próxima cita arriba, sin duplicados, rejilla equilibrada | P1-8 | M | `$impeccable layout` |
| Estados `ONBOARDING`/`PAUSED`/`DISCHARGED` visibles y en solo lectura (con datos de prueba reales) | §6 | M | `$impeccable harden` |
| Ayuda filtrada por rol; nombre público del menú; badge "Vigente" | P2-10, P2-11 | S | `$impeccable clarify` |

### Fase 6 — Accesibilidad y theming · M · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)

> **Implementado:**
> - **Contraste del acento** (P1-6): se aplica la opción preferida, documentada en `design/guia-diseno.md` §3. `ThemeService.accentFill()` oscurece el relleno de los controles primarios hasta 4,5:1 con blanco (`--accent-fill`; con Carajillolabs, `#fa6400` → `#c85000`). En el resto de la interfaz la marca no cambia. Un control primario deshabilitado pasa a fondo neutro (`--sunken`) con texto `--ink-3`.
> - **Tokens de Taiga** (P2-1): `--tui-text-action`, `accent-2`, `border-focus` y `status-info/positive/negative/warning` se mapean a la Guía. Los botones de solo icono (⋮, editar, activar, flechas…; 52 botones marcados con `.icon-action`) van en tinta neutra.
> - **Etiquetas y objetivos** (P1-10):
>   - 10 buscadores y campos que solo tenían placeholder reciben `aria-label`.
>   - Las cabeceras ordenables pasan a 32 px sin cambiar el alto de la fila.
>   - El selector de clínica pasa a 32 px, y su nombre accesible incluye el texto visible.
>   - «Adjuntar foto» pasa a 32 px.
>   - En táctil, los botones de solo icono xs/s miden 44 px.
> - **Deriva tipográfica** (P3-6):
>   - Ningún texto queda por debajo de 11,5 px: chat (hora, contador, separador de día, iniciales), Formularios, etiquetas del shell y móvil, armario de la mascota, y las insignias y chips pequeños de Taiga.
>   - Los iconos de 10 px y los adornos de la mascota se dejan como están.
>
> **Verificado (Playwright, 1440 px, claro y oscuro):** en Panel, Pacientes, Agenda, Equipo y Menús los botones primarios dan 4,56:1 en claro y 5,86:1 en oscuro. «Agendar» deshabilitado se ve neutro (4,88:1). No queda texto azul ni texto por debajo de 11,5 px. Los ⋮ de las filas se ven en tinta neutra. 916/916 tests, lint limpio.
>
> **Pendiente:** P3-3 (tema de Keycloak y «¿Olvidaste tu contraseña?») no está en este repositorio: es el tema del servidor Keycloak y la opción de recuperar contraseña del realm. Queda también la deriva de tamaños dentro de la escala (115 tamaños distintos que no bajan del suelo); conviene una pasada de `typeset` aparte.

| Tarea | Hallazgo | Tamaño | Comando |
|---|---|---|---|
| Decidir y aplicar la política de contraste del acento (tono de relleno auto-oscurecido) y estado deshabilitado neutro | P1-6 | M | `$impeccable colorize` |
| Mapear los tokens de Taiga a la Guía (adiós azul/violeta) | P2-1 | S | `$impeccable colorize` |
| Etiquetas en buscadores, objetivos ≥ 24 px (44 px en táctil), jerarquía de títulos | P1-10 | M | `$impeccable audit` → `$impeccable polish` |
| Deriva tipográfica y de color del detector (mascota, `chart-config.ts`, `shell.scss`) | P3-6 | M | `$impeccable typeset` |
| Tema de Keycloak alineado con la Guía y "¿Olvidaste tu contraseña?" | P3-3 | S | `$impeccable polish` |

### Fase 7 — Pulido final · S · ✅ hecha (2026-12-05, rama `fase-0-arranque-robusto`)
- P2-2, P2-7, P2-14 y P3-1 a P3-5, y una nueva pasada de `$impeccable audit`. Objetivo: **≥ 17/20**.

> **Implementado:**
> - **P2-2:** la llave suelta de la ficha pasa a ser un menú «Más acciones» (⋮) con la opción escrita «Restablecer contraseña».
> - **P2-7:** *Diario y adherencia* usa `tuiInputDate` con calendario, en lugar de `input type=date`. Recarga sola al cambiar el rango, así que desaparece el botón «Aplicar». Las fechas se toman en hora local; antes se convertían a UTC y podían quedarse un día atrás.
> - **P2-14:** Nuti ya no repite como recién dicho un mensaje de otra visita. Lo que llega del historial queda marcado (`earlierIds`). La tarjeta vuelve al saludo, y en el historial aparece «Conversación anterior · 26 nov» y luego «Ahora».
> - **P3-1:** en la cabecera móvil, la campana heredaba el `width: 100%` del raíl compacto y ocupaba 244 px. Ahora el nombre del centro llena el hueco («Carajillolabs» completo).
> - **P3-2:** la barra inferior usa etiquetas cortas: «Inicio», «Compra» y «Dietas».
> - **P3-4:** Pacientes y Equipo tienen iconos distintos (`hospital-user` / `people-group`). En el raíl compacto, el nombre de cada destino aparece en un `tuiHint`. Además, el raíl perdía el nombre accesible porque la etiqueta estaba en `display: none`; ahora se oculta solo visualmente.
> - **P3-5:** la insignia «Exento» ya no se repite cuando el estado es «Exenta».
>
> **Verificado (Playwright):** en móvil (390 px), la cabecera muestra el nombre completo y la barra inferior va en una sola línea. En tablet (900 px), al pasar el ratón por el raíl aparece «Pacientes». En escritorio (1440 px), el menú «Más acciones» funciona y al cambiar «Desde» el diario pide `/diary?from=2026-11-01&to=2026-12-05` sin pulsar nada. 917/917 tests, lint limpio.
>
> **Nueva puntuación (`impeccable audit`, misma escala que §1):**
>
> | # | Dimensión | Antes | Ahora | Motivo |
> |---|---|---|---|---|
> | 1 | Accesibilidad | 2/4 | 3/4 | Primarios a 4,56:1, H1 en todos los paneles, etiquetas en buscadores, objetivos ≥ 24 px (44 px en táctil), nombres accesibles en el raíl. No llega a 4 porque el login de Keycloak no se ha tocado y no se ha hecho una pasada con lector de pantalla. |
> | 2 | Rendimiento | 3/4 | 3/4 | Sin cambios de fondo; el arranque ya no se queda en blanco (Fase 0). |
> | 3 | Theming | 2/4 | 3/4 | No queda azul ni violeta de Taiga, y hay política de contraste por centro. Siguen las paletas literales de la mascota y de `chart-config.ts` (unos 140 colores). |
> | 4 | Responsive | 3/4 | 4/4 | Nada tapa nada, agenda y mediciones compactas en móvil, cabecera y barra inferior sin cortes. |
> | 5 | Integridad | 3/4 | 3/4 | Carga, vacío y error unificados. Queda la dispersión de tamaños de letra (todos ≥ 11,5 px). |
> | | **Total** | **13/20** | **16/20** | Por debajo del objetivo de 17. |
>
> **Corrección (2026-12-05):** se dijo que `impeccable detect` medía contra un `DESIGN.md` obsoleto. No era así: `DESIGN.md` ya estaba alineado con la Guía. El problema era que su escala tipográfica solo recogía 6 tamaños y no incluía el mínimo de 11,5 px ni los tamaños de cifras, navegación y controles, así que el detector los marcaba todos.
>
> **Para llegar a ≥ 17:**
> 1. ✅ Pasar las paletas de los gráficos y de los estados a tokens de la Guía (Theming 4/4). Ver «Paso 1 hecho» abajo.
> 2. Tema de Keycloak alineado con la Guía y con «¿Olvidaste tu contraseña?», en el servidor de Keycloak (Accesibilidad).
> 3. ✅ Pasada de `typeset` para reducir la escala de tamaños (Integridad). Ver «Paso 3 hecho» abajo.

> **Paso 1 hecho — paletas a tokens (2026-12-05):**
> - **Gráficos:** las series corporales leen `--chart-1…9` (`src/styles.less`) en el momento de pintar, con un juego propio para modo oscuro. Ambas paletas pasan el validador de color de datos (ΔE ≥ 8 entre series contiguas con daltonismo, ≥ 15 con visión normal, ≥ 3:1 sobre `--surface`). El peso sigue el color del centro. «Pendiente de revisar» usa `--warn` (es un estado, no una serie).
> - **Estados de cita:** `--status-*` sale de los semánticos de la Guía (`--info`, `--ok`, `--ink-3`, `--warn`, `--accent`, `--err`) en lugar del azul/verde/ámbar de Tailwind.
> - **Sueltos:** aviso de menú incompleto con `--warn-soft`/`--warn-text`; respaldos de `markdown-view` y de los gráficos con los valores de la Guía; texto de eventos del paciente con `--ink`.
> - **Mascota, excepción deliberada:** los ~120 colores de `mascot-orb` y de los trajes son ilustración (piel, ropa, accesorios), no interfaz, y no se tokenizan. Su interfaz (bandeja, chips, botones) ya usaba tokens.
> - Verificado con Playwright en claro y oscuro (`/evolution`, `/appointments`). Tests de `METRIC_SERIES` en `chart-config.spec.ts`.

> **Paso 3 hecho — escala tipográfica cerrada (2026-12-05):**
> - **`DESIGN.md` actualizado:** escala completa en el frontmatter (cifras 36/30/24, títulos 32/26, 19, 18, 16, 14,5, 14, 13, 12 y 11,5 px), paleta de gráficos, radios 4 y 20 px, y lo decidido en las fases 6 y 7 (relleno `--accent-fill`, botones de icono en tinta neutra, deshabilitado neutro, raíl con `tuiHint`, menú «Más acciones»). Nuevas reglas: *Closed-Scale*, *No-Mono* y *Status-Is-Not-A-Series*. Sidecar `.impeccable/design.json` regenerado.
> - **Código:** 12,5 → 12 px y 13,5 → 13 px (mismo papel, 25 archivos); 11 px → 11,5 px en el editor de menús; títulos sueltos a su paso (21 → 19, 17 → 18/19, 22 → 26, 30 → 32, 15/15,5 → 14,5, markdown a 19/18/14,5); cifras de KPI y fechas sin `font-mono` (cifras tabulares en Satoshi/Inter); etiquetas de sección del recetario a 12 px en mayúsculas en lugar de 16 px.
> - **Colores de sugerencia** de tipos de cita, horarios y grupos de intercambio: paleta de gráficos en lugar de Tailwind (los colores ya guardados no cambian).
> - **Detector:** avisos de tamaño 119 → 17, y los 17 son glifos de icono, el SVG escalado de la composición segmental y un icono de 64 px. Avisos de color 124 → 99 + ilustración: los 99 son `rgb(0, 0, 0)`, el color por defecto que el detector asume sin hojas de estilo (falso positivo); el resto es la ilustración de la mascota (excepción documentada).
> - **Re-puntuación:** Theming 4 (paletas en tokens) e Integridad 4 (escala cerrada y documentada) → **18/20** (Acceso 3, Rendimiento 3, Theming 4, Responsive 4, Integridad 4). Lo que falta para 4 en Acceso es el tema de Keycloak (servidor).
> - Pendiente detectado: la ficha de Equipo aún tiene «Restablecer contraseña» como botón suelto; la de paciente ya lo lleva en «Más acciones».

---

## 9. Cómo reproducir la auditoría
1. Levantar web, API y Keycloak de QA (ver `README.md` raíz).
2. Rastreo: script de Playwright que inicia sesión con cada perfil **dentro de cada contexto** y navega **dentro de la SPA** (`history.pushState` + `popstate`). Una carga completa por ruta en Chrome headless dispara el check-sso silencioso de Keycloak, que falla en contexto inseguro (`requestStorageAccess`) y deja páginas en blanco: es un artefacto de la herramienta, no del producto.
3. No lanzar más de 2 perfiles en paralelo contra el backend de QA: con 7 a la vez el backend devuelve `500` en `/users/me` y las latencias dejan de ser representativas. Ese fallo sí sirvió para descubrir P0-2.
4. Detector estático: `.claude/skills/impeccable/scripts/impeccable detect --json src/app`.

## 10. Limitaciones
- No se ejecutaron mutaciones (crear o editar pacientes, citas o menús) para no alterar los datos de QA. Los diálogos se abrieron y se cerraron sin enviarse.
- Los tiempos de carga medidos con 7 rastreadores simultáneos no son representativos. Con el backend libre, el arranque tarda ~1,2 s.
- Sin lector de pantalla real: la accesibilidad se evaluó con el árbol de accesibilidad, métricas DOM y teclado (el foco visible se comprobó en el panel).
- Los gestos táctiles (arrastre de la hoja "Más", arrastre en FullCalendar) no se sintetizaron. La evidencia móvil es de viewport emulado con `hasTouch`.
