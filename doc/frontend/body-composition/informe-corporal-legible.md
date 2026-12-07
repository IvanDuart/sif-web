# Informe corporal legible

## Objetivo

Unificar los conceptos y las explicaciones de composición corporal entre la ficha profesional y el informe del paciente. El objetivo es que una persona sin conocimientos clínicos entienda qué mide cada valor, cuál es su resultado y cómo interpretar el rango sin confundir conceptos relacionados.

## Cambios en la ficha profesional

Archivos: `src/app/features/users/user-detail.page.ts` y `.html`.

- La cuadrícula de composición pasa a tener siete métricas e incorpora **Masa muscular**.
- La masa muscular se muestra como porcentaje registrado por la báscula y kilogramos aproximados, derivados del peso del informe activo con `muscleMassKg`.
- La medición que aporta el informe y la que aporta `muscleMassPct` son la misma. `latestMeasurementWithComposition` elige por `measuredAt` entre las mediciones cargadas, no por posición de la página.
- Si el informe vigente procede únicamente de la instantánea del perfil y no hay medición asociada, la masa muscular muestra `—`: no se inventan kilos.
- Cada tarjeta incluye una definición breve. La masa muscular no dibuja barra ni estado de rango porque no existe un rango de referencia.
- Una masa magra por encima del rango se muestra como información neutra, no como error.
- El aviso del IMC usa un tono coherente con su clasificación: normopeso en verde, bajo peso en informativo, sobrepeso en aviso y obesidad en error.
- La grasa visceral ocupa la última fila completa para que su explicación no quede comprimida.

## Cambios en el informe del paciente

Archivos: `src/app/features/evolution/body-report.page.ts` y `.html`, más `body-report.ts` y los textos i18n.

- Nuevo bloque **Masa magra y masa muscular** con:
  - Masa magra en kg y su definición.
  - Masa muscular en % y kg aproximados, identificada como dato estimado de la báscula.
  - Aviso de ausencia cuando la toma no registra el porcentaje.
- La masa magra se añade a los rangos de referencia, usando `fatFreeMassMinKg` / `fatFreeMassMaxKg` del backend.
- Los kilos de masa muscular se derivan del peso de la misma medición con `muscleMassKg`, sin cambios de API.
- Los textos mantienen la distinción entre masa magra y masa muscular en español e inglés.

## Regla compartida

`src/app/shared/utils/body-composition.ts` concentra dos funciones puras:

- `muscleMassKg(musclePct, weightKg)`: convierte el porcentaje en kg redondeando a un decimal. Devuelve `null` sin porcentaje o sin peso válido.
- `latestMeasurementWithComposition(measurements)`: elige la medición con informe más reciente por fecha.

Sus pruebas están en `body-composition.spec.ts`.

## Textos comunes

Las definiciones se repiten en los espacios i18n de cada pantalla para respetar la estructura existente (`measurements` y `body_report`), pero mantienen el mismo contenido:

- **Masa magra:** todo lo que no es grasa; incluye músculo, huesos, agua, órganos y otros tejidos.
- **Masa muscular:** solo la parte de la masa magra atribuida al músculo, estimada por la báscula.
- **Grasa visceral:** índice de grasa alrededor de los órganos, no kg ni porcentaje.
- **Masa ósea:** estimación de la báscula; no mide densidad ósea.
- **Agua corporal:** agua estimada en el cuerpo; no es una recomendación de consumo.
- **IMC:** relación peso-altura; no distingue grasa de músculo.

## Accesibilidad y presentación

- Los estados siempre llevan texto además de color.
- No se añaden animaciones: son pantallas informativas sin interacción gestual.
- La jerarquía usa los tokens de `DESIGN.md` y componentes Taiga UI existentes.
- Los textos descriptivos usan `text-xs leading-relaxed` y los valores mantienen cifras tabulares.

## Verificación

- `npm run lint`
- `npm run build`
- `npm test -- --watch=false --browsers=ChromeHeadless --include=src/app/shared/utils/body-composition.spec.ts --include=src/app/features/evolution/body-report.spec.ts`
- Revisión visual de la ficha profesional y del informe del paciente con datos reales.
