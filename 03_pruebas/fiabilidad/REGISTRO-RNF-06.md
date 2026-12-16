# Registro de disponibilidad — RNF-06

Procedimiento: [RNF-06-DISPONIBILIDAD.md](RNF-06-DISPONIBILIDAD.md).

Monitores de UptimeRobot (cada 5 min): backend `/health`, backend
`/health/db`, backend `/health/servicios` (cubre calc-service e
ia-service por la red interna).

## Puesta en marcha

| Dato | Valor |
|---|---|
| Inicio de la medición | 10 de noviembre de 2026, 11:45 (hora de Ecuador) |
| Página de estado pública | https://stats.uptimerobot.com/C1cLVxJvdV |
| Monitores | `SolarQuote - API` (`/health`), `SolarQuote - Base de datos` (`/health/db`), `SolarQuote - Servicios internos` (`/health/servicios`) |
| Intervalo | 5 minutos (plan gratuito). |
| Alertas | Correo al equipo al caer y al recuperarse |
| Estado al iniciar | Los tres monitores en **Up**, 100 % |

**Falso positivo de la configuración (no cuenta como caída).** Al crear
los monitores por primera vez, el 10 de noviembre por la mañana, los tres
marcaron Down con código **405**. La API funcionaba: el plan gratuito de
UptimeRobot consulta con `HEAD` y los endpoints de salud solo aceptaban
`GET`. Se corrigió en el PR #69. Después de desplegarlo, los monitores se
borraron y se crearon de nuevo para que el porcentaje no incluya esas
horas. La medición válida empieza en la fecha de la tabla de arriba.

## Revisión semanal

| Fecha | Uptime del período — `/health` | Uptime del período — `/health/db` | Uptime del período — `/health/servicios` | Boceto real cargado (dependiente de Anthropic) | Observaciones |
|---|---|---|---|---|---|
| 13/12/2026 | 100 % (10/11 al 13/12) | 94,207 % (10/11 al 13/12) | 100 % (10/11 al 13/12) | No anotado | Primer corte. Una caída de `/health/db` del 28 al 30/11 (ver Incidentes). Informe: [disponibilidad-rnf-06.md](../reportes/disponibilidad-rnf-06.md) |

**Pausa del 14 de diciembre (no cuenta como caída).** El monitor de Base de
datos se pausó un rato mientras Neon pasaba al plan Launch y luego se
reanudó cada 5 minutos. El hueco que deja en el historial no es una caída.

## Incidentes (si hubo caídas)

Hora de la primera falla y de recuperación: las reporta UptimeRobot por
correo y en el dashboard de cada monitor.

| Fecha | Monitor (servicio) | Hora de la primera falla | Hora de recuperación | Minutos de caída | ¿≤ 5 min? | Causa |
|---|---|---|---|---|---|---|
| 28/11/2026 al 30/11/2026 | SolarQuote - Base de datos (`/health/db`, 503) | Sábado 28/11, 21:10 | Lunes 30/11, 19:06 aprox. | 2.756 | No | Probable: el monitor de `/health/db` cada 5 min no dejaba que Neon apagara la base y se agotó la cuota del plan gratuito (100 CU-hours, unas 400 h). Volvió con el reinicio de la cuota, el 1/12 a las 00:06 UTC. Confirmado el 14/12: diciembre iba en 86 de 100 CU-hours. Neon pasó al plan Launch ese día |

## Cálculo de disponibilidad del período

Horario laboral: lunes a viernes, de 08:00 a 17:00 (definido en el
procedimiento).

| Período | Horas de horario laboral | Minutos de caída | Disponibilidad | ¿≥ 99 %? |
|---|---|---|---|---|
| 10/11 al 13/12/2026, `/health` | 212,25 | 0 | 100 % | Sí |
| 10/11 al 13/12/2026, `/health/db` | 212,25 | 540 en horario laboral (2.756 en total) | 95,76 % (94,207 % en 24 h) | No |
| 10/11 al 13/12/2026, `/health/servicios` | 212,25 | 0 | 100 % | Sí |
