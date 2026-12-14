# 02. Código fuente

Código de los cuatro servicios de la arquitectura desacoplada.

## Servicios

| Carpeta | Tecnología | Responsabilidad | Despliegue |
|---|---|---|---|
| `backend/` | FastAPI + SQLAlchemy | API principal, autenticación, persistencia y orquestación | Railway |
| `frontend/` | React + TypeScript + Vite | Interfaz de usuario | Vercel |
| `calc-service/` | FastAPI | Cálculo de materiales y armado de la cotización | Railway |
| `ia-service/` | FastAPI + Claude API | Interpretación de bocetos y conteo de varillas | Railway |

## Organización interna del backend

```
backend/
├── app/
│   ├── core/        Configuración, base de datos, seguridad y dependencias
│   ├── models/      Entidades SQLAlchemy
│   ├── schemas/     Validación de entrada y salida con Pydantic
│   ├── routers/     Endpoints HTTP agrupados por módulo
│   └── services/    Lógica de negocio
├── alembic/         Migraciones versionadas de la base de datos
├── scripts/         Utilidades de administración
└── tests/           Pruebas automatizadas
```

Los routers solo pasan de HTTP a la lógica de negocio. Esa lógica está en
`services/`, así se puede probar sin levantar el servidor.

## Por qué las pruebas están aquí y no en `03_pruebas/`

pytest busca las pruebas dentro de cada servicio y la CI las corre desde la
raíz de cada uno. Si se mueven, ninguna de las dos las encuentra.

En `03_pruebas/` va la documentación de las pruebas: estrategia, matriz de
trazabilidad y reportes por sprint.

## Puesta en marcha

Ver `01_documentacion/manuales/SETUP-LOCAL.md`.

Los archivos `.env` no se suben al repositorio. Cada servicio tiene su
`.env.example` con las variables que necesita.
