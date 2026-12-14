# Informe de disponibilidad, RNF-06 (SQ-204)

Corte: 13 de diciembre de 2026, 23:00 (hora de Ecuador).

RNF-06 pide dos cosas: disponibilidad de al menos 99 % en horario laboral
y recuperación en no más de 5 minutos cuando algo falla. Cómo se mide está
en el [procedimiento](../fiabilidad/RNF-06-DISPONIBILIDAD.md) y los datos
de cada revisión van en el [registro](../fiabilidad/REGISTRO-RNF-06.md).
Este informe junta lo que hay al corte y dice qué falta.

## Qué se midió

Tres monitores de UptimeRobot sobre el backend en Railway, cada 5 minutos,
desde el 10 de noviembre de 2026 a las 11:45:

| Monitor | Endpoint | Qué cubre |
|---|---|---|
| SolarQuote - API | `/health` | La API responde |
| SolarQuote - Base de datos | `/health/db` | La conexión a Neon |
| SolarQuote - Servicios internos | `/health/servicios` | calc-service e ia-service por la red interna |

UptimeRobot mide las 24 horas, no solo el horario laboral. Si un monitor
marca 100 % en todo el día, también marca 100 % en cualquier franja de
horario laboral que se elija, así que no hace falta definir el horario para
este corte. Haría falta solo si apareciera una caída.

## Resultados al corte

| Monitor | Últimas 24 h | Últimos 7 días | Últimos 30 días | 10/11 al 13/12 | Incidentes | Minutos caído | Captura |
|---|---|---|---|---|---|---|---|
| SolarQuote - API | 100 % | 100 % | 100 % | 100 % | 0 | 0 | [01-api.png](../../05_evidencias/capturas/sprint-07/uptimerobot/01-api.png) |
| SolarQuote - Base de datos | 100 % | 100 % | 100 % | Pendiente | 0 | 0 | Pendiente |
| SolarQuote - Servicios internos | 100 % | 100 % | 100 % | Pendiente | 0 | 0 | Pendiente |

Las cifras de Base de datos y Servicios internos salen del mensaje de
Joseph del 13 de diciembre. Se pasan a definitivas cuando estén sus
capturas.

Detalle del monitor de la API, según la captura:

- Estado Up de forma continua durante 1 mes, 3 días y 11 horas, es decir,
  desde que se creó el monitor. En ese tiempo hizo unos 9.600 chequeos.
- Sin incidentes registrados ("Good job, no incidents").
- Tiempo de respuesta de la última hora: 226 ms en promedio, entre 203 y
  249 ms. Se consulta desde Europa, así que incluye la ida y vuelta entre
  continentes. Es un dato de referencia; RNF-06 no pone meta de tiempo de
  respuesta.

## Lectura frente a RNF-06

**Disponibilidad ≥ 99 %.** El monitor de la API cumple con 100 % en todo
el período medido. Los otros dos marcan 100 % en los últimos 30 días, pero
falta la captura de cada uno y aclarar lo del monitor de Base de datos
(ver Pendientes) antes de dar el requisito por cumplido.

**Recuperación ≤ 5 min.** No hubo caídas, así que no hubo nada de qué
recuperarse. Con estos datos se puede decir que el sistema no falló, pero
no cuánto tarda en volver cuando falla. Para medirlo hace falta una prueba
controlada (ver Pendientes).

## Límites de la medición

- **Plan gratuito.** No deja exportar el historial a CSV desde la web, y
  el resumen de 365 días y el MTBF están bloqueados. La evidencia son las
  capturas del panel de cada monitor. De todas formas, un CSV saldría
  vacío: lo que UptimeRobot guarda como registro son las caídas, y no hubo
  ninguna.
- **Chequeos cada 5 minutos.** Una falla que empiece y termine entre dos
  chequeos no se ve. Por eso "0 incidentes" quiere decir que no hubo caídas
  que coincidieran con un chequeo, no que el servicio nunca haya
  parpadeado. Con caídas así de cortas el porcentaje igual seguiría sobre
  el 99 %: haría falta que el servicio estuviera caído más de 7 horas en
  un mes para bajar de esa meta.
- **La duración de una caída se mide de 5 en 5 minutos.** Si hubiera una,
  UptimeRobot la registraría con esa resolución. Una caída de 2 minutos y
  una de 8 podrían verse parecidas, justo alrededor del límite de 5
  minutos que pide el requisito. Por eso la recuperación se mide aparte.
- **Una sola región.** El plan gratuito consulta desde Europa. Si se cae
  la red entre Europa y Railway, el monitor podría marcar una caída que en
  Ecuador no se nota, o al revés. No pasó en este período.
- **`/health` no prueba la IA de Anthropic.** El procedimiento pide cargar
  un boceto real en cada revisión para cubrir eso. Esas cargas no quedaron
  anotadas en el registro.

## Pendientes

1. Capturas de los monitores Base de datos y Servicios internos, con el
   mismo formato que la de la API (Joseph).
2. Aclarar por qué el monitor de Base de datos dice "Up 13 days" y los
   otros dos "1 mes": si fue una caída tendría que aparecer como incidente,
   y si fue un reinicio o una edición del monitor, anotarlo como tal
   (Joseph).
3. Prueba controlada de recuperación: reiniciar el backend desde Railway
   en un horario sin uso, consultar `/health` cada 10 segundos hasta que
   vuelva a responder 200 y anotar el tiempo. Se hace con la aprobación de
   los dos, porque toca producción.
4. Repetir el corte antes de la entrega final, sobre todo después de pasar
   a la base de producción limpia (SQ-198), y actualizar este informe y las
   cifras del documento.
