# Pruebas de extremo a extremo (SQ-137)

Recorrido completo del usuario en el navegador con Playwright. El código y
la forma de correrlas están en
[`02_codigo_fuente/frontend/e2e/`](../../02_codigo_fuente/frontend/e2e/README.md).
Cada corrida se registra aquí, de la más reciente a la más antigua.

## Dónde se corren

En el ambiente controlado: el sistema completo levantado en local, con una
base de PostgreSQL propia de la prueba. Es el ambiente que define el
alcance para las pruebas. No hay una preview con base de pruebas, y las
pruebas no se corren contra producción: cada corrida crea un cliente, un
proyecto y una cotización, y consume un número de proforma.

## Caso de prueba

Una planta real cotizada por HEXtructure. El nombre del cliente y el
número de su proforma se omiten hasta confirmarlo con HEXtructure, porque el
repositorio es público.

| Dato | Valor |
|---|---|
| Terreno | (0, 0), (29, −26), (122, 100), (92, 122), en metros. Área de 5.878 m² |
| Potencia objetivo | 1.209,6 kWp |
| Panel | Trina Solar Vertex N 720 Wp (2.384 × 1.303 mm) |
| Inversores | 4 × Huawei SUN2000-330KTL-H1 de 300 kW |
| Bloques | L = 10, A = 28 a mano, pasillos de 1,5 m |
| Resultado esperado | 6 bloques de 10 × 28, 1.680 paneles, 1.209,6 kWp |

Cantidades que se comprueban en la cotización (fórmula f(L, A, B) de
calc-service):

| Material | Cantidad |
|---|---|
| VAR1650 | 870 |
| VAR1350 | 1.044 |
| HEX_V18MM | 1.914 |
| SOP_A | 870 |
| SOP_V | 696 |
| SOP_V_E | 348 |
| ANT_B | 1.740 |
| ANT_VAR | 1.740 |
| CLAMP_F | 240 |
| CLAMP_I | 3.240 |

En la proforma real de referencia SOP_V y SOP_V_E van en 695 y 349: Santiago pasó un
soporte de intermedio a extremo a mano. La suma (1.044) es la misma.

## Corrida 4: 14 de diciembre de 2026, ambiente controlado

Agrega el flujo de validación de materiales con el Personal de
Producción, que pide SQ-137. La corrida 3 lo había hecho todo con el
Gerente General.

| Dato | Valor |
|---|---|
| Versión | Rama `test/SQ-137-flujo-validacion`: `develop` en `b82daf3` más los PR #162 y #163 |
| Ambiente | El mismo de la corrida 3 |
| Usuarios | Gerente General y Personal de Producción creados para la prueba |
| Resultado | **3 de 3 pruebas aprobadas**, 30,1 s en total |

| Prueba | Duración | Resultado |
|---|---|---|
| Del cliente a la proforma | 6,8 s | Aprobada |
| Despacho, recepción y seguimiento (Gerente) | 8,2 s | Aprobada |
| Personal de Producción: despacho completo y recepción con faltantes | 14,5 s | Aprobada |

### Personal de Producción (14,5 s)

| Paso | Qué se comprueba | Resultado | Captura |
|---|---|---|---|
| Cotización nueva | El Gerente emite otra cotización del caso de referencia y sale | Aprobado | |
| Permisos | El menú solo tiene Dashboard, Despacho en planta y Recepción en terreno. Generar layout, la cotización y Usuarios llevan a "No tienes permisos" | Aprobado | 13-produccion-menu.png |
| Despacho | Las cantidades vienen de la cotización; sale todo, sin diferencias ni justificación | Aprobado | |
| Recepción | VAR1650 llega con 868 de 870: se marca Diferencia con su observación; el resto OK; foto de evidencia. El reporte dice 11 de 11 revisados y 1 con diferencia, con −2 en VAR1650 | Aprobado | 14-recepcion-con-faltantes.png |
| Seguimiento | El Personal de Producción marca la propuesta como instalada | Aprobado | 15-produccion-instalada.png |

### Observaciones

| # | Pantalla | Observación | Severidad | Estado |
|---|---|---|---|---|
| 8 | Login después de "Salir" | El Gerente salía desde una cotización y, al entrar el Personal de Producción en el mismo navegador, el sistema lo llevaba a esa cotización y mostraba "No tienes permisos". Pasa en una computadora compartida en planta, también si el Gerente deja la pestaña abierta y el token vence | Media | Corregida en el PR #163: si el destino del login no es para el perfil que entra, va al inicio. Repetida tras la revisión del #163: 3 de 3 |
| 9 | Recepción en terreno | Las cantidades salían sin separador de miles (12703 despachadas, 1740 por material) | Baja | Corregida en el PR #162 |
| 5 | Recepción en terreno | La prueba marca LOG como un material recibido más, como en la corrida 1 | Media | Pendiente de la respuesta de Santiago: si la logística sale de la validación, hay que quitar ese paso de las pruebas 2 y 3 |

## Corrida 3: 14 de diciembre de 2026, ambiente controlado

Comprueba que las observaciones 1 a 4 de la corrida 1 quedaron corregidas
en `develop`.

| Dato | Valor |
|---|---|
| Versión | `develop` en `b82daf3` (tras los PR #157, #159 y #160) |
| Ambiente | Local: frontend con Vite, backend, calc-service e ia-service con uvicorn, PostgreSQL 16 nueva con las migraciones al día |
| Navegador | Chromium 1243 (Playwright 1.63.0), 1440 px de ancho, zona horaria America/Guayaquil |
| Usuario | Gerente General creado para la prueba |
| Resultado | **2 de 2 pruebas aprobadas**, 14,2 s en total |

| Prueba | Duración | Resultado |
|---|---|---|
| Del cliente a la proforma | 6,9 s | Aprobada: 1.680 paneles, 1.209,6 kWp, las 10 cantidades de la tabla y la proforma en Word y Excel |
| Despacho, recepción y seguimiento | 6,8 s | Aprobada: VAR1350 con 1.043 y diferencia −1, recepción con foto y la propuesta en "Instalada" |

El primer intento falló en la cotización: la prueba esperaba "1044" y la
pantalla ya muestra "1.044". Es la observación 3 corregida, así que se
ajustó la prueba para comparar con el formato de Ecuador.

Estado de las observaciones de la corrida 1:

| # | Estado en la corrida 3 | Captura |
|---|---|---|
| 1 | Corregida: los 6 bloques se ven completos y la leyenda va debajo del dibujo | 03-layout-mapa.png, 04-layout-plano.png |
| 2 | Corregida: "Tipo", "L × A", "Paneles por bloque", "Bloques iguales" y "Compacto" se leen separados | 04-layout-plano.png |
| 3 | Corregida: precios como "$ 6.264,00" y cantidades como "1.044" en el detalle de la cotización | 06-cotizacion.png |
| 4 | Corregida: "1.680 (1.209,6 kWp)" en la planta del proyecto | 06-cotizacion.png |
| 5 | Sigue igual: LOG aparece en despacho y recepción. Pendiente con Santiago | 08-despacho.png, 10-recepcion.png |

Observaciones nuevas:

| # | Pantalla | Observación | Severidad | Estado |
|---|---|---|---|---|
| 6 | Seguimiento, reportes de despacho y de recepción | Las cantidades salen sin separador de miles (1740, 3240, 1044), mientras que el detalle de la cotización ya muestra 1.740 | Baja | Corregida en el PR #162 |
| 7 | Detalle de la cotización, totales | Dice "IVA (15.00%)", con punto decimal | Baja | Corregida en el PR #162 |

Las capturas de esta corrida están en
[`05_evidencias/capturas/sprint-07/e2e/`](../../05_evidencias/capturas/sprint-07/e2e/).
Las de la corrida 1, con las observaciones antes de corregirlas, quedan en
[`e2e/corrida-1/`](../../05_evidencias/capturas/sprint-07/e2e/corrida-1/)
para comparar el antes y el después.

## Corrida 2: 13 de diciembre de 2026, producción (excepción)

Se corrió una sola vez contra producción para comprobar el sistema
desplegado. No se repite ahí: las siguientes corridas van en el ambiente
controlado.

| Dato | Valor |
|---|---|
| Versión | La desplegada a las 21:35 (hora de Ecuador): frontend en Vercel (solarquote-hextructure.vercel.app), backend, calc-service e ia-service en Railway |
| Ambiente | Producción actual: `/health` responde `environment: production` y `/health/servicios` da calc-service e ia-service en `ok` |
| Navegador | Chromium 1243 (Playwright 1.63.0), 1440 px de ancho, zona horaria America/Guayaquil |
| Usuario | "Pruebas E2E", perfil Gerente General, creado para esta prueba |
| Resultado | **2 de 2 pruebas aprobadas**, 43,4 s en total |

| Prueba | Duración | Resultado |
|---|---|---|
| Del cliente a la proforma | 22,2 s | Aprobada: 1.680 paneles, 1.209,6 kWp, las 10 cantidades de la tabla y la proforma CT-029-2026 en Word y Excel |
| Despacho, recepción y seguimiento | 20,6 s | Aprobada: VAR1350 con 1.043 y diferencia −1, recepción con foto y la propuesta en "Instalada" |

Los pasos tardan entre 2 y 4 veces más que en local por la red. Los más
lentos son el Paso 1 (7,3 s) y el despacho y la recepción (8 s cada uno).

Las capturas de esta corrida no se suben al repositorio porque muestran
datos del cliente creados antes de anonimizar la prueba. En la captura de
la cotización la planta todavía estaba cargando: desde esta corrida
la prueba espera al plano antes de tomar la captura.

Esta corrida dejó datos de prueba en producción: el cliente y el proyecto
de prueba que crea la corrida y la cotización CT-029-2026, ya instalada, y la
numeración de proformas avanzó. Esa base se limpia antes de usarla con
HEXtructure (SQ-198).

Se confirman las observaciones 3 y 5 de la corrida 1. En el detalle de la
cotización, los precios salen en formato de EE. UU. ($6,612.00) y el precio
por Wp en el de Ecuador ($ 0,0333). LOG sigue en despacho y recepción.

## Corrida 1: 13 de diciembre de 2026, ambiente controlado

| Dato | Valor |
|---|---|
| Versión | `develop` en `eafda3e` (tras el PR #153) |
| Ambiente | Local: frontend con Vite, backend y calc-service con uvicorn, PostgreSQL 16 con las migraciones al día |
| Navegador | Chromium 1243 (Playwright 1.63.0), 1440 px de ancho, zona horaria America/Guayaquil |
| Usuario | Gerente General creado para la prueba |
| Resultado | **2 de 2 pruebas aprobadas**, 15,4 s en total |

### Del cliente a la proforma (7,8 s)

| Paso | Qué se comprueba | Resultado | Captura |
|---|---|---|---|
| Paso 1 | Cliente nuevo desde el asistente, ubicación por coordenadas, terreno por coordenadas con área de 5.878 m² | Aprobado | 01-terreno.png |
| Paso 2 | Panel de 720 W del catálogo, inversor de 300 kW; la cantidad sale sola: 4 inversores | Aprobado | 02-equipo.png |
| Paso 3 | L = 10, A = 28 a mano, pasillos de 1,5 m: 6 bloques compactos de 10 × 28, 1.680 paneles, 1.209,6 kWp | Aprobado | 03-layout-mapa.png, 04-layout-plano.png |
| Confirmación | El resumen muestra el bloque 10 × 28 × 6 compacto y los 4 inversores | Aprobado | 05-confirmacion.png |
| Cotización | Número de proforma CT-NNN-AAAA, ítem 10 × 28 × 6 y las 10 cantidades de la tabla | Aprobado | 06-cotizacion.png |
| Proforma | Descarga en Word y en Excel con el número de proforma en el nombre | Aprobado | (no se suben: `.docx` y `.xlsx` están excluidos de git) |

### Despacho, recepción y seguimiento (7,6 s)

| Paso | Qué se comprueba | Resultado | Captura |
|---|---|---|---|
| Despacho | La cotización aparece en la lista; las cantidades a despachar vienen de la cotización; VAR1350 sale con 1.043 y la justificación | Aprobado | 08-despacho.png |
| Reporte de despacho | VAR1350 queda con 1.043 despachadas y diferencia −1 | Aprobado | 09-reporte-despacho.png |
| Recepción | Los 11 materiales marcados como recibidos, quién recibe y una foto de evidencia | Aprobado | 10-recepcion.png, 11-reporte-recepcion.png |
| Seguimiento | La propuesta pasa por Cotizada, Despachada, Recibida e Instalada | Aprobado | 12-seguimiento-instalada.png |

Capturas en
[`05_evidencias/capturas/sprint-07/e2e/corrida-1/`](../../05_evidencias/capturas/sprint-07/e2e/corrida-1/).
Son de una repetición en el mismo ambiente, con los nombres del cliente ya
anonimizados: 2 de 2 aprobadas, 15,5 s.

### Observaciones

Ninguna detiene el flujo. Las 1 a 4 están corregidas en el PR #157
(SQ-138). La 5 queda pendiente hasta confirmarla con Santiago.

| # | Pantalla | Observación | Severidad | Estado |
|---|---|---|---|---|
| 1 | Paso 3 y confirmación (Mapa y Plano) | En el caso de referencia el bloque de la esquina inferior izquierda queda cortado por el borde del dibujo y por la leyenda | Baja | Corregida en el PR #157 |
| 2 | Paso 3, tabla de bloques | Los encabezados "Tipo" y "L × A" se pegan ("TipoL × A"), y "Bloques iguales" con "Compacto" | Baja | Corregida en el PR #157 |
| 3 | Detalle de la cotización | Los precios salen en formato de EE. UU. ($6,264.00) y las cantidades sin separador de miles (1044); en el resto del sistema y en la proforma va el formato de Ecuador ($ 6.264,00 y 1.044) | Baja | Corregida en el PR #157 |
| 4 | Detalle de la cotización, "Planta del proyecto" | Dice "1680 (1.209,6 kWp)": el número de paneles sin separador de miles | Baja | Corregida en el PR #157 |
| 5 | Despacho y recepción | La logística (LOG) aparece como un material más para despachar y recibir, con cantidad 1 | Media: confirmar con Santiago si se quita de la validación | Pendiente con Santiago |

### Lo que quedó fuera

- El conteo de varillas por IA no entra en esta prueba: se mide con fotos
  reales en SQ-196 y SQ-201.
