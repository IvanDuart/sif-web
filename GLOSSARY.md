# sif-web

Gestión de centros de nutrición: el nutricionista (staff) lleva la ficha de cada paciente, y el paciente consulta y registra sus propios datos. Las dos vistas del mismo dato deben decir lo mismo.

## Composición corporal

**Informe de composición corporal**:
La lectura clínica de una medición con báscula: valores globales, clasificaciones, rangos de referencia del paciente, análisis segmental y simetría. Lo ve igual el nutricionista en la ficha y el paciente en «Mi informe».
_Avoid_: informe corporal (a secas), body report, composition report

**Alerta de asimetría**:
Un par de extremidades (superiores o inferiores) cuyos lados difieren más de lo admitido en grasa o en masa magra. La decide el backend; la interfaz no la recalcula.
_Avoid_: alerta de segmento, alerta de grasa (cuando se refiere a cualquiera de los dos ejes)

**Gráfica de evolución**:
La serie temporal de las mediciones de un paciente, en dos vistas: composición (peso, IMC, % grasa, % músculo, % agua) y antropometría (perímetros en cm). Distingue las tomas del paciente y las pendientes de revisión.
_Avoid_: chart de mediciones, histórico

## Citas

**Cita activa**:
Una cita pendiente (`PROPOSED`) o confirmada (`SCHEDULED`) que aún no ha terminado. Un paciente solo puede tener una; con ella, lo que toca es reagendar, no pedir otra.
_Avoid_: cita vigente, cita abierta

**Cita próxima**:
Una cita cuya hora de inicio todavía no ha llegado. Que sea próxima no dice nada de si está activa.
_Avoid_: siguiente cita, cita futura

**Pendiente de cierre**:
Una cita confirmada cuya hora ya pasó sin marcarse como completada ni como no presentada.

**No presentada**:
Una cita a la que el paciente no acudió (`NO_SHOW`). Siempre se muestra como un resultado negativo.
_Avoid_: ausencia, falta
