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
| Causa | Cuota del plan gratuito de Neon agotada (ver abajo) |

Durante esas horas `/health` siguió en 200, porque ese endpoint no toca la
base. Para quien usara el sistema, en la práctica no funcionaba: sin base
no hay inicio de sesión ni datos. Por eso el monitor de la API solo no
basta para decir que el sistema está disponible.

**Causa: el propio monitor gastó la cuota de Neon.** La base
está en el plan gratuito de Neon, que da 100 horas de cómputo (CU-hours)
por proyecto al mes. Con el tamaño mínimo de 0,25 CU eso alcanza para unas
400 horas de base encendida. Neon apaga la base sola después de 5 minutos
sin consultas, pero el monitor de `/health/db` la consulta cada 5 minutos,
así que en la práctica no la dejaba apagarse y la tenía encendida las 24
horas.

Las fechas cuadran. Desde el 10 de noviembre a las 11:45, 400 horas
seguidas se acaban hacia el 27 de noviembre. La caída empezó el 28 a las
21:10, un poco después; la diferencia puede venir de ratos en que la base
sí alcanzó a apagarse entre dos chequeos. La base volvió el 1 de diciembre
a las 00:06 UTC, cuando Neon reinicia la cuota, sin que hubiera ningún
despliegue en ese momento (el último commit en develop antes de eso es del
30 de noviembre a las 09:32).

**Confirmado el 14 de diciembre.** La consola de Neon mostró que en
diciembre ya se llevaban 86 de las 100 CU-hours del plan gratuito, con el
monitor consultando cada 5 minutos. A ese ritmo la base se iba a apagar
hacia el 16 de diciembre, igual que en noviembre.

**Qué se hizo.** El mismo 14 de diciembre Neon pasó al plan Launch, que
cobra por uso en lugar de tener una cuota fija al mes. El cómputo quedó
fijo en 0,25 CU, sin autoescalado, con el apagado a los 5 minutos sin uso
y alertas de gasto por correo. El monitor de Base de datos sigue cada 5
minutos para que el corte final de RNF-06 se mida igual que este. Mientras
se hacía el cambio el monitor estuvo pausado un rato, así que el 14 de
diciembre aparece un hueco en su historial: es una pausa, no una caída.

## Lectura frente a RNF-06

**Disponibilidad ≥ 99 %.** UptimeRobot mide las 24 horas y da 94,207 %
para la base de datos. RNF-06 habla de horario laboral, que el
procedimiento fija de lunes a viernes, de 08:00 a 17:00. Con eso el período
tiene 212,25 horas laborales y la caída se comió las 9 horas del lunes 30.
Eso da 95,76 %. Con cualquier horario parecido el resultado es el mismo:
para quedarse en el 99 % la caída no podía pasar de unas 2 horas laborales
en todo el período.

**Recuperación ≤ 5 min.** La única caída duró casi 46 horas. No cumple.
En ese momento las alertas de los tres monitores le llegaban solo a Joseph
(sección "To be notified" de las capturas), y la caída empezó un sábado en
la noche. El plan gratuito de UptimeRobot solo avisa al correo de la
cuenta, así que desde el 15 de diciembre ese correo reenvía las alertas de
UptimeRobot a Esteban. El estado de los tres monitores también se puede ver
en cualquier momento en la [página de estado
pública](https://stats.uptimerobot.com/C1cLVxJvdV).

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

1. Prueba controlada de recuperación: reiniciar el backend desde Railway
   en un horario sin uso, consultar `/health/db` cada 10 segundos hasta
   que vuelva a responder 200 y anotar el tiempo. Se hace con la
   aprobación de los dos, porque toca producción.
2. Al crear la base de producción limpia (SQ-198), dejarla en el mismo plan
   y con la misma configuración de cómputo.
3. Repetir el corte antes de la entrega final, ya con la base nueva, y
   actualizar este informe y las cifras del documento. En ese corte, no
   contar el hueco del 14 de diciembre como caída.
