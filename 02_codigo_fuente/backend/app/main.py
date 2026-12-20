"""
Punto de entrada del backend principal de SolarQuote.

Arranque en local:
    uvicorn app.main:app --reload

Documentación interactiva:
    http://localhost:8000/docs
"""

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.errores import manejador_422
from app.routers import (
    auth,
    bocetos,
    cliente,
    condiciones,
    cotizacion,
    equipo,
    health,
    inversor,
    layout,
    material,
    panel,
    perfiles,
    planta,
    proformas,
    proyectos,
    tablero,
    terreno,
    usuarios,
    validacion,
)

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="API del sistema de cotización de estructuras fotovoltaicas — HEXtructure Solar S.A.S.",
    docs_url="/docs",
    redoc_url="/redoc",
)

# CORS
# Permite que el frontend (otro dominio) consuma esta API.
# Lista fija para producción y local; el regex cubre las previews de Vercel.
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_origin_regex=settings.CORS_ORIGIN_REGEX,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mensajes de validación en español, con el loc intacto (RF-02 y en general).
app.add_exception_handler(RequestValidationError, manejador_422)

# Rutas
app.include_router(health.router)
app.include_router(auth.router, prefix="/api/auth", tags=["Autenticación"])

# Seguridad (RF-11): perfiles con permisos por opción de menú y usuarios
app.include_router(perfiles.router)
app.include_router(usuarios.router)

# Módulo 4: Administración (clientes, precios de materiales). Antes
# de proyectos: el alta de proyectos consume GET /api/clientes (ver
# MODELOS-COMPARTIDOS.md).
app.include_router(cliente.router)
app.include_router(material.router)
app.include_router(inversor.router)
app.include_router(panel.router)

# Proyectos: raíz del trabajo técnico. Cada router trae su propio
# prefijo porque el terreno cuelga del proyecto: /api/proyectos/{id}/terreno
app.include_router(proyectos.router)

# Módulo 1: Layout solar
app.include_router(terreno.router)
app.include_router(equipo.router)
app.include_router(layout.router)

# Módulo 2: Bocetos del cliente (RF-04 y RF-05)
app.include_router(bocetos.router)

# Condiciones de la proforma por defecto, para la confirmación del Paso 3 y del boceto
app.include_router(condiciones.router)

# Módulo 3: Cotización
app.include_router(cotizacion.router)
app.include_router(planta.router)
# Descarga del PDF desde el enlace de WhatsApp, sin sesión
app.include_router(proformas.router)

# Módulo 4: Administración: tablero de indicadores (RF-13)
app.include_router(tablero.router)

# Validación de materiales: despacho, recepción y estado de la propuesta (RF-14 a RF-16)
app.include_router(validacion.router)


@app.get("/", tags=["Diagnóstico"])
def root() -> dict:
    return {
        "mensaje": f"{settings.APP_NAME} v{settings.APP_VERSION}",
        "documentacion": "/docs",
    }
