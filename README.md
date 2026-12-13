# SolarQuote

Sistema web para la gestión y cotización de estructuras fotovoltaicas de
**HEXtructure S.A.S.**

Proyecto Capstone de Ingeniería de Software, Universidad de Las Américas.

| | |
|---|---|
| **Autores** | Joseph Augusto Flores Iza · Esteban Alejandro Narváez Acurio |
| **Tutora** | Anita Yánez |
| **Cliente** | HEXtructure S.A.S., Ibarra, Imbabura |
| **Periodo** | Septiembre 2026 a enero 2027 |

---

## Qué resuelve

HEXtructure fabrica estructuras metálicas reutilizables para paneles
fotovoltaicos montados sobre suelo. Hasta ahora cada cotización se hacía
calculando los materiales a mano en hojas de cálculo, unos 45 minutos por
proyecto, y no quedaba registro de lo que se despachaba ni de lo que llegaba
a obra.

SolarQuote lee el diseño, calcula los materiales, arma la proforma y sigue
la propuesta hasta que se instala.

---

## Estructura del repositorio

```
solarquote/
├── 01_documentacion/      Arquitectura, gestión del proyecto y manuales
├── 02_codigo_fuente/      Código de los cuatro servicios
├── 03_pruebas/            Estrategia, trazabilidad y reportes de pruebas
├── 04_despliegue_ci_cd/   Configuración y guías de despliegue
├── 05_evidencias/         Evidencias del proceso por sprint
└── .github/workflows/     Integración continua
```

`.github/workflows/` está en la raíz porque GitHub Actions solo lee esa
carpeta. Si se mueve a `04_despliegue_ci_cd/`, la CI deja de correr.

Las pruebas automáticas están junto a cada servicio (`backend/tests/`,
`calc-service/tests/`, `ia-service/tests/` y `frontend/src/__tests__/`),
porque ahí las buscan pytest, Vitest y la CI. En `03_pruebas/` va la
documentación: estrategia, matriz de trazabilidad y reportes.

---

## Arquitectura

Arquitectura desacoplada. La elegimos frente a una monolítica con una matriz
ponderada basada en ISO/IEC 25010:2023 (4,25 frente a 3,70).

| Servicio | Tecnología | Plataforma | Ubicación |
|---|---|---|---|
| Frontend | React 19 + TypeScript + Vite | Vercel | `02_codigo_fuente/frontend/` |
| Backend principal | FastAPI + SQLAlchemy | Railway | `02_codigo_fuente/backend/` |
| Servicio de cálculo | FastAPI | Railway | `02_codigo_fuente/calc-service/` |
| Servicio de IA | FastAPI + API de Claude | Railway | `02_codigo_fuente/ia-service/` |
| Base de datos | PostgreSQL | Neon | |

---

## Alcance funcional

16 requerimientos funcionales en cinco módulos.

| Módulo | Requerimientos | Qué hace |
|---|---|---|
| 1. Layout | RF-01 a RF-03 | Terreno y caminos, panel e inversor, layout solar automático |
| 2. Boceto | RF-04, RF-05 | Lectura del boceto del cliente con IA y edición del diseño |
| 3. Cotización | RF-06, RF-07 | Cálculo de materiales y proforma en Word y Excel |
| 4. Administración | RF-08 a RF-13 | Catálogos, clientes, historial, usuarios y tablero |
| 5. Validación | RF-14 a RF-16 | Despacho con conteo de varillas por IA, recepción y seguimiento |

**Actores:** Gerente General (todos los módulos) y Personal de Producción
(solo el módulo de validación).

---

## Puesta en marcha

Los pasos completos están en
[`01_documentacion/manuales/SETUP-LOCAL.md`](01_documentacion/manuales/SETUP-LOCAL.md).

```bash
git clone <url-del-repositorio>
cd solarquote/02_codigo_fuente
```

**Requisitos:** Python 3.12, Node.js 20, Git.

Las credenciales y secretos no se suben al repositorio. Cada servicio tiene
un `.env.example` con las variables que necesita.

---

## Documentación

| Documento | Contenido |
|---|---|
| [Modelos compartidos](01_documentacion/arquitectura/MODELOS-COMPARTIDOS.md) | Entidades que usan los dos módulos |
| [Decisiones de seguridad](01_documentacion/arquitectura/DECISIONES-SEGURIDAD.md) | Decisiones tomadas y alternativas que se evaluaron |
| [Roadmap](01_documentacion/gestion/ROADMAP.md) | Planificación hasta la entrega |
| [Backlog](01_documentacion/gestion/jira/solarquote-backlog.csv) | Épicas, historias y subtareas de Jira |
| [Setup local](01_documentacion/manuales/SETUP-LOCAL.md) | Cómo levantar el entorno de desarrollo |
| [Despliegue](04_despliegue_ci_cd/guias/DESPLIEGUE.md) | Publicación en Railway, Vercel y Neon |

---

## Metodología

Seguimos el modelo en cascada (decisión CC-01 del 12 de octubre de 2026).
En Jira se planifican las tareas de cada paquete de la EDT y se agrupan en
sprints de dos semanas. Las capturas de cada sprint se guardan en
`05_evidencias/`.

### Ramas

```
main          producción, se actualiza al cerrar un sprint o en la entrega
 └── develop  integración del equipo
      └── feat/SQ-00-descripcion
```

Todo cambio entra por pull request y lo revisa el otro integrante. Nadie
mergea su propio PR sin esa revisión.

### Commits

```
<tipo>(<alcance>): <descripción en imperativo>
```

Tipos: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`

```
feat(layout): agregar cálculo de área útil descontando caminos
fix(auth): corregir expiración del token
```
