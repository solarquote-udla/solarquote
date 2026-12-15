# Reporte de pruebas, corte del 14 de diciembre de 2026

Estado de todas las pruebas al cierre del Sprint 7, para la sección 7.3
del informe (SQ-142). Sigue la
[estrategia de pruebas](../estrategia/ESTRATEGIA-PRUEBAS.md); el detalle
por requisito está en la
[matriz de trazabilidad](../trazabilidad/MATRIZ-TRAZABILIDAD.md).

Medido sobre `develop` en `b82daf3` (tras el PR #160), en local con
PostgreSQL 16, igual que el job `backend` del CI.

## Resumen

| Indicador | Valor |
|---|---|
| Pruebas automatizadas en el CI | **1.383**, todas aprobadas |
| Pruebas de extremo a extremo (automatizadas con Playwright, en el ambiente controlado) | 2 en `develop`; 3 con la prueba del Personal de Producción (corrida 4) |
| Cobertura de líneas | Backend 96 %, calc-service 98 %, ia-service 96 % |
| Crecimiento desde el corte del 17 de noviembre | 958 → 1.383 (+425) |
| Pull requests integrados en `develop` del 7 de noviembre al 14 de diciembre | 87 |
| Ejecuciones del CI en ese periodo | 220 en pull requests y 93 en `develop` |

## Pruebas por nivel

| Nivel | Qué cubre | Herramienta | Pruebas |
|---|---|---|---|
| Unitarias | Cálculo de equipo, layout y geometría; fórmula f(L, A, B); lectura de DXF, DWG y PDF; conteo de varillas con la API simulada | pytest | 354 del backend, 33 de calc-service y 132 de ia-service: **519** |
| Integración | Endpoints de la API con PostgreSQL real: permisos, clientes, cotizaciones, proforma, validación, migraciones | pytest + TestClient + PostgreSQL 16 | **428** del backend |
| Interfaz | Pantallas con los servicios simulados: formularios, avisos, navegación del asistente, permisos del menú, formatos | Vitest + Testing Library | **436** en 47 archivos |
| Extremo a extremo | Del cliente a la proforma y del despacho a la instalación, en el navegador con el sistema completo | Playwright | 3 (ver [registro de corridas](extremo-a-extremo.md)) |

Las pruebas del backend que necesitan base se cuentan aparte corriendo la
suite sin base de pruebas: 354 pasan solas y 428 piden PostgreSQL.

| Componente | Pruebas | Cobertura | Corte anterior (17/11) |
|---|---|---|---|
| Backend | 782 | 96 % (5.526 líneas, 210 sin cubrir) | 593 |
| calc-service | 33 | 98 % (119 líneas, 2 sin cubrir) | 32 |
| ia-service | 132 | 96 % (783 líneas, 31 sin cubrir) | 96 |
| Frontend | 436 | No se mide | 237 |
| **Total** | **1.383** | | **958** |

## Integración continua

`.github/workflows/ci.yml` corre cuatro trabajos en cada pull request y en
cada push a `develop`: `backend` (pytest, una sola head de migraciones y
upgrade → downgrade → upgrade), `calc-service`, `ia-service` y `frontend`
(lint, pruebas y build). Las dos ramas protegidas no aceptan un merge sin
los cuatro en verde y sin la aprobación del otro integrante. Evidencia:
capturas de la regla `proteger-develop` en GitHub (14/12):
[activa y sin excepciones](../../05_evidencias/capturas/sprint-07/github/proteccion-develop-1.png),
[1 aprobación obligatoria](../../05_evidencias/capturas/sprint-07/github/proteccion-develop-2.png) y
[los 4 checks obligatorios, con la rama al día](../../05_evidencias/capturas/sprint-07/github/proteccion-develop-3.png).
La regla `proteger-main` pide lo mismo para `main` y además bloquea el
force push.

| Periodo: 7 de noviembre a 14 de diciembre | Ejecuciones | Aprobadas | Fallidas | Canceladas |
|---|---|---|---|---|
| En pull requests | 220 | 211 | 7 | 2 |
| En `develop` (después de cada merge) | 93 | 91 | 0 | 2 |

Las 7 fallidas fueron en ramas todavía en revisión: el CI detuvo el merge
hasta que se corrigieron. `develop` no tuvo ninguna ejecución fallida en el
periodo.

Última ejecución en `develop`:
[49212874159](https://github.com/solarquote-udla/solarquote/actions/runs/49212874159),
del 13 de diciembre a las 23:31 (hora de Ecuador), con los cuatro
trabajos en verde:

| Trabajo | Duración |
|---|---|
| backend | 1 min 9 s |
| frontend | 55 s |
| ia-service | 31 s |
| calc-service | 9 s |

## Pruebas de extremo a extremo

Están automatizadas con Playwright; se lanzan a mano porque necesitan el
sistema completo, así que no corren en el CI. Se lanzan en el ambiente
controlado (todo en local con una base propia) y cada
corrida se registra en [extremo-a-extremo.md](extremo-a-extremo.md).

| Corrida | Fecha | Ambiente | Resultado |
|---|---|---|---|
| 1 | 13/12 | Local | 2 de 2, con 5 observaciones |
| 2 | 13/12 | Producción, una sola vez | 2 de 2 |
| 3 | 14/12 | Local, `develop` | 2 de 2; observaciones 1 a 4 corregidas, 2 nuevas |
| 4 | 14/12 | Local, con la prueba del Personal de Producción | 3 de 3; 2 observaciones nuevas, corregidas |

## Requisitos no funcionales medidos

| Requisito | Estado | Dónde |
|---|---|---|
| RNF-05 Navegadores y celular | Cumple en Chrome, Firefox y Edge (11/11); falta Safari en un Mac | [REGISTRO-RNF-05.md](../compatibilidad/REGISTRO-RNF-05.md) |
| RNF-06 Disponibilidad | No cumple (medido al 13/12). La base de datos estuvo caída 45 h 56 min, del 28 al 30 de noviembre. Causa probable: se agotó la cuota gratis de Neon porque el monitor de `/health/db`, cada 5 minutos, no deja que la base se apague | [REGISTRO-RNF-06.md](../fiabilidad/REGISTRO-RNF-06.md) |
| RNF-01 y RNF-03 Lectura de bocetos | Pendiente con los 10 bocetos reales (SQ-195) | [Protocolo de aceptación](../aceptacion/PROTOCOLO-ACEPTACION.md) |
| Conteo de varillas | Pendiente con 10 fotos reales (SQ-196) | [Protocolo de aceptación](../aceptacion/PROTOCOLO-ACEPTACION.md) |

## Pendiente

- Medir RNF-01 y RNF-03 con los bocetos reales (SQ-195) y el conteo de
  varillas con fotos reales (SQ-196, SQ-201).
- Sesión de aceptación con HEXtructure (SQ-200) y sus métricas (SQ-202).
- Repetir la corrida de extremo a extremo sobre `develop` cuando entren
  las ramas de esta corrida 4.
