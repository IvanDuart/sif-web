# Gráficas en el chat de Nuti (`draw_canvas`)

Contrato de la Fase 3: Nuti puede contestar con una gráfica o una tabla además de con
texto («enséñame cómo ha evolucionado el peso de Ana», «ingresos por mes»). El frontend
dibuja con un catálogo cerrado de bloques; nunca recibe HTML.

Se apoya en el protocolo de herramientas de cliente de
[`doc/assistant/assistant-frontend.md`](../../assistant/assistant-frontend.md)
(evento `client_tool`, `POST .../runs/{runId}/tool-results`, plazos, detener). Aquí solo
va lo que cambia.

## Decisiones

| Pregunta | Decisión |
|---|---|
| ¿Quién declara `draw_canvas`? | **El backend.** No pasa por `ClientToolValidator`, así que no le afectan los topes de 2 KB ni de 3 niveles, y el esquema no se puede manipular desde el cliente. Si el navegador declara una herramienta con ese nombre, se descarta como cualquier nombre fuera de la lista blanca. |
| ¿Qué puede referenciar `data`? | **Solo resultados de herramientas de lectura de servidor ejecutadas en ese mismo turno**, con los permisos de quien pregunta. Ni turnos anteriores ni datos que mande la pantalla. |
| ¿Qué serie va primero? | La evolución de mediciones: `get_measurement_evolution`. Además `get_patient_adherence` ya da `weekly` y `get_revenue_summary` da ahora `byMonth`. |

## 1. Anunciar la capacidad

En `POST /api/tenant/{tenantId}/assistant/sessions/{sessionId}/messages/stream`:

```json
{
  "content": "¿Cómo ha evolucionado el peso de Ana?",
  "clientTools": [ ... ],
  "pageContext": { ... },
  "capabilities": ["canvas"]
}
```

- Sin `capabilities` (o sin `"canvas"`) no se ofrece `draw_canvas`: los clientes
  antiguos no cambian.
- Solo en el endpoint de streaming. El bloqueante (`.../messages`) nunca la ofrece,
  porque no tiene canal para mandarla al navegador.
- Valores desconocidos se ignoran. Máximo 16 valores de 32 caracteres.
- No hace falta declarar ninguna otra herramienta de cliente: `canvas` funciona solo.

## 2. El evento `client_tool`

Igual que cualquier herramienta de cliente, con `name: "draw_canvas"`. Los `args` son el
**lienzo ya resuelto**: las referencias `data` ya se han sustituido por los valores.

```text
event: client_tool
data: {"runId":"…","callId":"…","name":"draw_canvas","args":{ …lienzo… }}
```

### Forma del lienzo

```json
{
  "title": "Peso de Ana",
  "blocks": [
    {
      "type": "line",
      "size": "wide",
      "title": "Peso",
      "unit": "kg",
      "source": "Mediciones",
      "labels": ["2026-09-01", "2026-10-01", "2026-11-01"],
      "values": [73.0, 72.4, 71.0],
      "data": { "tool": "get_measurement_evolution", "path": "points" }
    },
    {
      "type": "kpi",
      "size": "small",
      "title": "Ingresos del mes",
      "unit": "€",
      "values": [2400.0],
      "data": { "tool": "get_revenue_summary", "path": "total" }
    },
    {
      "type": "donut",
      "size": "small",
      "title": "Reparto",
      "labels": ["Hecho", "Saltado"],
      "values": [8.0, 2.0],
      "computed": true
    },
    {
      "type": "bars",
      "size": "wide",
      "title": "Adherencia por semana",
      "unavailable": true
    },
    {
      "type": "table",
      "size": "full",
      "title": "Ingresos por mes",
      "columns": ["Mes", "Ingresos"],
      "rows": [["2026-11", "1100"], ["2026-12", "400"]],
      "data": { "tool": "get_revenue_summary", "path": "byMonth" }
    },
    { "type": "note", "size": "wide", "text": "Datos hasta hoy." }
  ]
}
```

| Campo | Tipo | Notas |
|---|---|---|
| `title` | string | Título del lienzo. Puede faltar. |
| `blocks[].type` | `kpi` \| `line` \| `bars` \| `donut` \| `table` \| `note` | Un tipo desconocido descarta el bloque. |
| `blocks[].size` | `small` \| `wide` \| `full` | Siempre viene. Por defecto: `kpi` → `small`, `table` → `full`, el resto → `wide`. |
| `blocks[].title`, `unit`, `source` | string | Opcionales. |
| `labels` | string[] | `line`, `bars`, `donut`. Las fechas llegan en ISO (`2026-10-01` o `2026-10-01T09:00:00Z`): el formato de pantalla es cosa del frontend. |
| `values` | number[] | Serie principal. En `kpi`, un solo valor. Puede contener `null` (hueco) si los escribió el modelo. |
| `values2` | number[] | Segunda serie opcional (`line`, `bars`). Puede contener `null`. |
| `columns` | string[] | `table`: cabeceras. |
| `rows` | string[][] | `table`: celdas ya en texto. |
| `text` | string | `note`. |
| `data` | `{tool, path}` | Solo informativo: de qué herramienta salen los valores. Su presencia significa que los números son de los datos. |
| `computed` | `true` | Los números los escribió el modelo, no salen de una herramienta. Pintar «Calculado por Nuti». |
| `unavailable` | `true` | La referencia no se resolvió. El bloque llega sin valores: pintar «sin datos». |

Un bloque nunca lleva a la vez `computed` y `unavailable`, ni `data` con `unavailable`.

### Topes (se recorta, no se rechaza)

| Qué | Tope |
|---|---|
| Bloques por lienzo | 8 |
| Puntos por serie (`values`, `values2`, `labels`) | 400; se quedan los **últimos** (los más recientes) |
| Series | 2 (`values` y `values2`) |
| Filas de tabla | 50 |
| Columnas de tabla | 6 |
| `title` (lienzo y bloque) y `source` | 80 caracteres |
| `text` de `note` | 280 caracteres |
| `unit` | 24 caracteres |

Los números llegan con 4 decimales como mucho.

## 3. Datos por referencia (`data`)

El modelo no copia números: escribe una referencia y el backend la sustituye **antes** de
mandar el evento. Forma que escribe el modelo:

```json
{ "type": "line", "title": "Peso",
  "data": { "tool": "get_measurement_evolution", "path": "points", "x": "date", "y": "value" } }
```

| Campo | Qué es |
|---|---|
| `tool` | Herramienta de lectura **ya ejecutada en este turno**. Si se llamó varias veces, se usa el último resultado. |
| `path` | Ruta con puntos dentro de su resultado hasta una lista (o un número, en `kpi`). |
| `x` | Campo de cada elemento para `labels`. Sin él, las etiquetas son `1, 2, 3…`. |
| `y` | Campo numérico para `values`. |
| `y2` | Campo para `values2`, opcional. |
| `columns` | `table`: campos a leer de cada fila (las cabeceras salen del `columns` del bloque). |

Reglas de la resolución:

- Los elementos sin valor en `y` no generan punto (un hueco no es un cero).
- Si todas las etiquetas son fechas ISO, los puntos se ordenan de más antiguo a más
  reciente (`get_patient_measurements` los devuelve al revés).
- Si `path` apunta a un mapa de objetos (por ejemplo `byMealType` de la adherencia), cada
  clave es una etiqueta: útil para `donut`.
- En `kpi`, `path` puede apuntar a un número (`total`) o a una lista con `y` (se toma el
  último elemento).
- Si la herramienta no se ejecutó, la ruta no existe o no queda ningún punto, el bloque
  sale con `unavailable: true`.
- Si el modelo manda a la vez `data` y `values`, **gana `data`**.

### Series disponibles

| Herramienta | `path` | `x` | `y` | Notas |
|---|---|---|---|---|
| `get_measurement_evolution` (nueva) | `points` | `date` | `value` | Una métrica, histórico completo, de más antigua a más reciente. Devuelve también `metric`, `unit`, `count`. |
| `get_patient_measurements` | `measurements` | `measuredAt` | `weightKg`, `bodyFatPct`, `muscleMassPct`, `waistCm`, `bmi` | Histórico, pero solo las **20 últimas** y de más reciente a más antigua. Para dibujar, mejor la anterior. |
| `get_patient_adherence` | `weekly` | `weekStart` | `adherenceRate`, `plannedMeals`, `doneMeals`… | Ya existía. También `byMealType` (mapa, para `donut`). |
| `get_revenue_summary` | `byMonth` | `month` (`YYYY-MM`) | `revenue` | Nuevo: una fila por mes del rango (`label` trae el mes corto, «nov»). `total` sirve para un `kpi`. |

`get_measurement_evolution(patientId?, metric, from?, to?)`: `metric` es uno de
`weightKg`, `bmi`, `bodyFatPct`, `muscleMassPct`, `bodyWaterPct`, `visceralFatLevel`,
`boneMassKg`, `waistCm`, `hipsCm`, `chestCm`, `armCm`. `from`/`to` en `YYYY-MM-DD`,
opcionales. Comprueba la visibilidad del paciente como el resto de lecturas de ficha.

## 4. Resultado de la herramienta

El navegador contesta como cualquier herramienta de cliente:

```http
POST /api/tenant/{tenantId}/assistant/runs/{runId}/tool-results
{ "callId": "…", "result": { "ok": true } }
```

Basta con `ok` (y `reason` si no se pudo pintar). El backend **no** reenvía ese eco al
modelo: le manda su propio resultado, porque es él quien sabe qué se resolvió.

```json
{ "ok": true, "drawn": 2, "unavailable": ["Adherencia por semana"] }
```

- `drawn`: bloques pintados con datos (los `unavailable` no cuentan).
- `unavailable`: títulos de los bloques sin datos (o `bloque N` si no tienen título).
- Con `ok: false` o `reason` en la respuesta del navegador, el modelo recibe
  `{ "ok": false, "drawn": 0, "unavailable": [...], "reason": "…" }` y contesta con texto.
- Plazo: 60 s, como las herramientas mecánicas. Si vence, `reason: "tool_timeout"`.
- Cuenta como un paso de cliente, con el mismo presupuesto que el resto.

## 5. Historial: campo `canvas` de `AssistantMessageDto`

El último lienzo pintado con éxito en el turno se guarda con el mensaje final del
asistente (`assistant_message.tool_payload`), y vuelve en:

- el `done` del stream (`assistantMessage.canvas`);
- `GET .../sessions/{sessionId}/messages` (cada mensaje).

```json
{
  "id": "…",
  "sessionId": "…",
  "role": "ASSISTANT",
  "content": "Ha bajado 2 kg desde septiembre, a un ritmo constante.",
  "attachment": null,
  "canvas": { "title": "Peso de Ana", "blocks": [ … ] },
  "createdAt": "2026-12-20T10:00:00Z"
}
```

- `canvas` **solo aparece** en mensajes del asistente que lo tengan; en el resto el campo
  no viaja (ni siquiera como `null`).
- Tiene exactamente la misma forma que los `args` del evento `client_tool`, así que se
  redibuja con el mismo código.
- Si en un turno se pintan varios lienzos, se guarda el **último**.
- No se guarda si el turno se detiene, ni si acaba devolviendo una `pendingAction` (con
  SSE eso solo pasa cuando se agotan los pasos de cliente): el lienzo se vio en vivo,
  pero no queda en el historial.

Lo que vuelve a ver el modelo en turnos posteriores es solo una línea añadida al texto,
por ejemplo `[gráfica: Peso de Ana, 3 puntos]`, nunca los datos.

## 6. Comportamiento que se le pide al modelo

Solo cuando se ofrece `draw_canvas`, el prompt del sistema añade:

- dibujar solo para una evolución, una comparación o un reparto, o con 3 o más puntos;
  lo que se contesta con una cifra no se dibuja;
- llamar primero a la herramienta de lectura y después a `draw_canvas` con `data`, sin
  copiar números;
- acompañar siempre la gráfica con una o dos frases con la conclusión;
- si el resultado trae `unavailable`, decirlo en vez de inventar.
