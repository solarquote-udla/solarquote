# Informe de disponibilidad, RNF-06 (SQ-204)

Corte: 13 de diciembre de 2026, 23:00 (hora de Ecuador).

RNF-06 pide dos cosas: disponibilidad de al menos 99 % en horario laboral
y recuperación en no más de 5 minutos cuando algo falla. Cómo se mide está
en el [procedimiento](../fiabilidad/RNF-06-DISPONIBILIDAD.md) y los datos
de cada revisión van en el [registro](../fiabilidad/REGISTRO-RNF-06.md).

**Resultado del corte: RNF-06 no se cumple.** La API y los servicios
internos estuvieron arriba todo el período, pero la conexión a la base de
datos se cayó un fin de semana y tardó casi dos días en volver.

## Qué se midió

Tres monitores de UptimeRobot sobre el backend en Railway, cada 5 minutos,
desde el 10 de noviembre de 2026 a las 11:45:

| Monitor | Endpoint | Qué cubre |
|---|---|---|
| SolarQuote - API | `/health` | La API responde |
| SolarQuote - Base de datos | `/health/db` | La conexión a Neon |
| SolarQuote - Servicios internos | `/health/servicios` | calc-service e ia-service por la red interna |

## Resultados

| Monitor | Últimos 7 días | Últimos 30 días | 10/11 al 13/12 | Incidentes | Tiempo caído | Captura |
|---|---|---|---|---|---|---|
| SolarQuote - API | 100 % | 100 % | 100 % | 0 | 0 | [01-api.png](../../05_evidencias/capturas/sprint-07/uptimerobot/01-api.png) |
| SolarQuote - Base de datos | 100 % | 93,620 % | 94,207 % | 1 | 1 d 21 h 56 min | [02-base-de-datos.png](../../05_evidencias/capturas/sprint-07/uptimerobot/02-base-de-datos.png) |
| SolarQuote - Servicios internos | 100 % | 100 % | 100 % | 0 | 0 | [03-servicios-internos.png](../../05_evidencias/capturas/sprint-07/uptimerobot/03-servicios-internos.png) |

Vista general de los tres monitores:
[04-monitores.png](../../05_evidencias/capturas/sprint-07/uptimerobot/04-monitores.png).

## La caída de la base de datos

| Dato | Valor |
|---|---|
| Inicio | Sábado 28 de noviembre de 2026, 21:10 |
| Fin | Lunes 30 de noviembre de 2026, 19:06 aprox. (inicio más la duración) |
| Duración | 1 día, 21 horas, 56 minutos |
| Respuesta de `/health/db` | 503 Service Unavailable |
| Causa | Sin confirmar (ver abajo) |

Durante esas horas `/health` siguió en 200, porque ese endpoint no toca la
base. Para quien usara el sistema, en la práctica no funcionaba: sin base
no hay inicio de sesión ni datos. Por eso el monitor de la API solo no
basta para decir que el sistema está disponible.

**Causa probable.** La recuperación coincide con el 1 de diciembre a las
00:06 UTC, apenas empezado el mes, y no hubo ningún despliegue en ese
momento (el último commit en develop antes de eso es del 30 de noviembre
a las 09:32). Eso apunta a que la base de Neon, que está en el plan
gratuito, se quedó sin horas de cómputo del mes el 28 de noviembre y
volvió cuando se reinició la cuota. Hay que confirmarlo en la consola de
Neon (uso del mes de noviembre) y en los logs del backend en Railway de
esa noche.

## Lectura frente a RNF-06

**Disponibilidad ≥ 99 %.** UptimeRobot mide las 24 horas y da 94,207 %
para la base de datos. RNF-06 habla de horario laboral, que el documento
no define. Si se toma de lunes a viernes, de 08:00 a 17:00, el período
tiene 212,25 horas laborales y la caída se comió las 9 horas del lunes 30.
Eso da 95,76 %. Con cualquier horario parecido el resultado es el mismo:
para quedarse en el 99 % la caída no podía pasar de unas 2 horas laborales
en todo el período.

**Recuperación ≤ 5 min.** La única caída duró casi 46 horas. No cumple.
Las alertas de los tres monitores le llegan solo a Joseph (sección "To be
notified" de las capturas), y la caída empezó un sábado en la noche.

La API y los servicios internos sí cumplen las dos metas en el período.

## Límites de la medición

- **Plan gratuito de UptimeRobot.** No deja exportar el historial a CSV
  desde la web y el resumen de 365 días está bloqueado. La evidencia son
  las capturas del panel de cada monitor. El monitor de Base de datos
  tiene "Export logs", pero solo listaría esta caída, que ya está en la
  captura.
- **Chequeos cada 5 minutos.** Una falla que empiece y termine entre dos
  chequeos no se ve, y la duración de una caída se mide de 5 en 5 minutos.
  Para una caída de 46 horas eso no cambia nada, pero sí importa para
  medir la meta de 5 minutos de recuperación.
- **Una sola región.** El plan gratuito consulta desde Europa. Si se cae
  la red entre Europa y Railway, el monitor podría marcar una caída que en
  Ecuador no se nota, o al revés. En esta caída no aplica: el 503 lo
  devuelve el propio backend.
- **`/health` no prueba la IA de Anthropic.** El procedimiento pide cargar
  un boceto real en cada revisión para cubrir eso. Esas cargas no quedaron
  anotadas en el registro.
- **Los tiempos de respuesta de las capturas son de la última hora.** API
  226 ms, Base de datos 870 ms y Servicios internos 343 ms en promedio,
  consultando desde Europa. Sirven de referencia; RNF-06 no pone meta de
  tiempo de respuesta.

## Qué hacer

1. Confirmar la causa en la consola de Neon y en los logs de Railway del
   28 de noviembre (Joseph).
2. Si fue la cuota de Neon, decidir antes de la base de producción limpia
   (SQ-198) cómo evitar que se repita: revisar cuánto cómputo usa el
   sistema al mes, que la base se suspenda cuando no hay uso, o pasar a un
   plan pagado. Las pruebas de extremo a extremo contra producción también
   gastan cuota.
3. Agregar a Esteban a las alertas de UptimeRobot, para que una caída no
   dependa de que una sola persona vea el correo.
4. Prueba controlada de recuperación: reiniciar el backend desde Railway
   en un horario sin uso, consultar `/health/db` cada 10 segundos hasta
   que vuelva a responder 200 y anotar el tiempo. Se hace con la
   aprobación de los dos, porque toca producción.
5. Repetir el corte antes de la entrega final, ya con la base nueva, y
   actualizar este informe y las cifras del documento.
