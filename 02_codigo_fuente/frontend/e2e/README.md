# Pruebas de extremo a extremo (SQ-137)

Recorren el sistema completo en el navegador con Playwright, con los datos
de una planta real cotizada por HEXtructure (el nombre del cliente se omite
hasta confirmarlo con HEXtructure): 1.209,6 kWp, paneles de 720 W, 4
inversores de 300 kW, bloques de L = 10 y A = 28 a mano, pasillos de 1,5 m
y 1.680 paneles.

| Prueba | Recorrido |
|---|---|
| Caso de referencia: del cliente a la proforma | Cliente nuevo → Paso 1 terreno por coordenadas → Paso 2 panel e inversores → Paso 3 layout → confirmación → cotización con los materiales de la fórmula → descarga en Word y Excel |
| Caso de referencia: despacho en planta y recepción en terreno | Despacho de la cotización anterior con una varilla menos y su justificación → reporte de despacho → recepción con foto de evidencia → seguimiento hasta "Instalada" |
| Personal de Producción: despacho completo y recepción con faltantes | El Gerente emite otra cotización y sale → entra el Personal de Producción: solo ve Despacho y Recepción, y las pantallas de cálculo, cotizaciones y usuarios lo mandan a "No tienes permisos" → despacha todo lo cotizado → recibe con 2 varillas de 1650 de menos y su observación → marca la propuesta como instalada |

La segunda prueba usa la cotización que emite la primera, así que corren
en orden y en un solo navegador. La tercera emite su propia cotización.

Las pruebas no dependen de la IA: el conteo de varillas se ingresa a mano
porque necesita fotos reales (SQ-196 y SQ-201) y la clave de Anthropic.

## Qué necesita

- El sistema levantado: frontend, backend, calc-service y la base con las
  migraciones al día (el catálogo de paneles, inversores y materiales sale
  de ellas).
- Un usuario con el perfil Gerente General.
- Para la tercera prueba, un usuario con el perfil Personal de Producción.
  Sin él, esa prueba se salta.

## En el CI

El job `e2e` de `.github/workflows/ci.yml` las corre en cada PR y en cada
push a develop y main. Levanta en el runner un PostgreSQL desechable, corre
las migraciones, crea los dos usuarios con `scripts/crear_usuarios_e2e.py`
(backend) y levanta calc-service, el backend y el frontend compilado
(`npm run build` y `vite preview`, lo mismo que se publica). El ia-service no
se levanta porque estas pruebas no usan la IA. El reporte y las capturas
quedan como artefacto `e2e-resultados` de la corrida, por 14 días.

Todavía no es un check obligatorio de develop ni de main.

Las corridas de cada corte se siguen registrando en `03_pruebas/reportes/`.

Se corren en el ambiente controlado: el sistema completo en local con
una base propia. Cada corrida crea un cliente, un proyecto y una
cotización nuevos con "E2E" en el nombre, y consume un número de
proforma. No las corras contra producción.

## Cómo correrlas

En local, con el backend en el puerto 8000, calc-service en el 8002 y el
frontend con `npm run dev`. Los usuarios se crean con el mismo script del CI
(desde `backend/`, con las variables `E2E_*` definidas):
`python -m scripts.crear_usuarios_e2e`.

```bash
cd 02_codigo_fuente/frontend
npx playwright install chromium
E2E_EMAIL=gerente@ejemplo.com E2E_PASSWORD='la-clave' \
E2E_PRODUCCION_EMAIL=produccion@ejemplo.com E2E_PRODUCCION_PASSWORD='otra-clave' \
npm run e2e
```

Contra un ambiente desplegado que tenga su propia base de pruebas (hoy no
hay ninguno):

```bash
E2E_BASE_URL=https://la-preview.vercel.app E2E_EMAIL=gerente@ejemplo.com E2E_PASSWORD='la-clave' npm run e2e
```

## Resultados

Todo queda en `e2e-resultados/` (excluida de git):

- `capturas/`: una captura por paso y la proforma descargada en Word y Excel.
- `reporte/`: el reporte HTML de Playwright (`npx playwright show-report e2e-resultados/reporte`).
- `resultados.json`: la duración y el estado de cada paso.
- `artefactos/`: la traza de las pruebas que fallan (`npx playwright show-trace ...`).
