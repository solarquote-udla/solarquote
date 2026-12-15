# 03 — Pruebas

Documentación y evidencia del proceso de pruebas.

> **El código de las pruebas no está aquí.** Vive junto a cada servicio en
> `02_codigo_fuente/*/tests/`, porque pytest lo descubre por ubicación y la
> canalización de CI lo ejecuta desde ahí. Esta carpeta reúne la
> documentación del proceso, que es lo que corresponde a la sección 7.3 del
> formato capstone.

## Contenido

### `estrategia/`

Alcance, niveles y tipos de prueba; ambientes y datos de prueba;
herramientas seleccionadas y su justificación.

### `reportes/`

Resultados por iteración: pruebas ejecutadas, porcentaje aprobado, defectos
encontrados por severidad y correcciones aplicadas.

## Documentos

- [Estrategia de pruebas](estrategia/ESTRATEGIA-PRUEBAS.md)
- [Matriz de trazabilidad requisitos → pruebas](trazabilidad/MATRIZ-TRAZABILIDAD.md)
- [Protocolo de pruebas de aceptación](aceptacion/PROTOCOLO-ACEPTACION.md)
- [Checklist de compatibilidad (RNF-05)](compatibilidad/CHECKLIST-RNF-05.md)
- [Procedimiento de disponibilidad (RNF-06)](fiabilidad/RNF-06-DISPONIBILIDAD.md)
- [Reporte del Sprint 2](reportes/sprint-02.md)
- [Reporte del Sprint 3](reportes/sprint-03.md)
- [Reporte del Sprint 4](reportes/sprint-04.md)
- [Reporte del corte del 14 de diciembre](reportes/corte-14-diciembre.md)
- [Pruebas de extremo a extremo](reportes/extremo-a-extremo.md)
- [Informe de disponibilidad (RNF-06)](reportes/disponibilidad-rnf-06.md)

### `aceptacion/`

Protocolo de las pruebas de aceptación con HEXtructure (casos, mediciones
de RNF-01 y RNF-03, tiempo por cotización y cuestionario SUS) y el
registro que se llena en cada sesión. Los casos reales (bocetos, proformas
y fotos) no se suben: la carpeta `casos/` está excluida de git.

### `compatibilidad/`

Checklist de RNF-05 (Chrome, Firefox, Edge y Safari) y el registro que se
llena al recorrerla. Las capturas de pantalla no se suben: la carpeta
`capturas/` está excluida de git.

### `fiabilidad/`

Procedimiento para medir la disponibilidad (RNF-06) con un monitor
externo (UptimeRobot) sobre los `/health` del backend, incluido
`/health/servicios` (que cubre a calc-service e ia-service por la red
interna de Railway, sin dominio público), y el registro de cada
revisión.

### `trazabilidad/`

Qué prueba cubre cada regla de cada requisito (RF y RNF), la cobertura de
código por servicio y los huecos pendientes.

## Cobertura actual

Corte del 14 de diciembre de 2026: **1.383 pruebas automatizadas**, todas
aprobadas. Detalle en el
[reporte del corte](reportes/corte-14-diciembre.md) y, por requisito, en
la [matriz de trazabilidad](trazabilidad/MATRIZ-TRAZABILIDAD.md).

| Componente | Pruebas | Cobertura de líneas |
|---|---|---|
| Backend (API principal) | 782 | 96 % |
| calc-service | 33 | 98 % |
| ia-service | 132 | 96 % |
| Frontend (interfaz) | 436 | — |

Las pruebas de extremo a extremo (Playwright) se corren a mano en cada
corte: ver el [registro de corridas](reportes/extremo-a-extremo.md).

Pendientes: las mediciones de RNF-01 y RNF-03 con bocetos reales y el conteo de varillas con fotos de lotes reales.

## Ejecución

```bash
cd 02_codigo_fuente/backend
pytest

cd 02_codigo_fuente/calc-service
pytest

cd 02_codigo_fuente/ia-service
pytest

cd 02_codigo_fuente/frontend
npm test

# Extremo a extremo, con el sistema levantado (ver frontend/e2e/README.md)
E2E_EMAIL=... E2E_PASSWORD=... npm run e2e
```