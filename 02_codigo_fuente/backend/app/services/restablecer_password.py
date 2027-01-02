"""
Restablecer la contraseña desde "¿Olvidaste tu contraseña?" (RF-11, DS-10).

El usuario escribe su correo y le llega un enlace para crear una
contraseña nueva. El enlace es un token firmado con SECRET_KEY, sin tabla
en la base, y deja de servir:
  - a los MINUTOS_ENLACE_PASSWORD minutos;
  - apenas se usa: lleva el `version_token` del usuario, que sube con cada
    cambio de contraseña y también al desactivar la cuenta;
  - si el correo del usuario cambió después de pedirlo.

El token tiene `aud`, así que no sirve para entrar al sistema, y el token
del login no sirve aquí.

La respuesta al pedir el enlace es la misma exista o no el correo, y el
envío se hace después de responder: ni el mensaje ni la demora delatan qué
correos están registrados.
"""

import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from threading import Lock

import jwt
from sqlalchemy import select
from sqlalchemy.orm import Session, lazyload

from app.core.config import settings
from app.core.security import hash_password
from app.models.usuario import Usuario
from app.services import correo

AUDIENCIA = "restablecer-password"
MAX_PEDIDOS_POR_HORA = 3
VENTANA = timedelta(hours=1)

logger = logging.getLogger(__name__)


class EnvioNoDisponible(Exception):
    """El servidor no tiene configurado el correo o la dirección del frontend."""


class DemasiadosPedidos(Exception):
    """Ya se pidieron MAX_PEDIDOS_POR_HORA enlaces para ese correo."""


class EnlaceNoValido(Exception):
    """El enlace venció, ya se usó o no lo firmó el sistema."""


@dataclass(frozen=True)
class CorreoRestablecer:
    """Lo que necesita el envío, ya sin depender de la sesión de la base."""

    usuario_id: int
    destinatario: str
    nombre: str
    enlace: str


# Pedidos recientes por correo. En memoria: el backend corre en un solo
# proceso, y si se reinicia lo único que pasa es que la cuenta vuelve a cero.
_pedidos: dict[str, list[datetime]] = {}
_candado = Lock()


def _registrar_pedido(email: str) -> None:
    """Cuenta el pedido, esté o no registrado el correo, para no delatarlo."""
    ahora = datetime.now(timezone.utc)
    with _candado:
        for clave in list(_pedidos):
            _pedidos[clave] = [momento for momento in _pedidos[clave] if ahora - momento < VENTANA]
            if not _pedidos[clave]:
                del _pedidos[clave]
        recientes = _pedidos.setdefault(email, [])
        if len(recientes) >= MAX_PEDIDOS_POR_HORA:
            raise DemasiadosPedidos()
        recientes.append(ahora)


def crear_token(usuario: Usuario) -> str:
    datos = {
        "sub": str(usuario.id),
        "ver": usuario.version_token,
        "email": usuario.email,
        "aud": AUDIENCIA,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=settings.MINUTOS_ENLACE_PASSWORD),
    }
    return jwt.encode(datos, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def preparar_correo(db: Session, email: str) -> CorreoRestablecer | None:
    """
    El correo que hay que enviar, o None si no hay una cuenta activa con
    esa dirección. Lanza `EnvioNoDisponible` o `DemasiadosPedidos`.
    """
    if not correo.correo_configurado() or not settings.url_frontend:
        raise EnvioNoDisponible()
    email = email.strip().lower()
    _registrar_pedido(email)

    usuario = db.scalar(select(Usuario).options(lazyload(Usuario.perfil)).where(Usuario.email == email))
    if usuario is None or not usuario.activo:
        return None
    return CorreoRestablecer(
        usuario_id=usuario.id,
        destinatario=usuario.email,
        nombre=usuario.nombre,
        # Después de "#" para que el token no quede en los registros de ningún servidor
        enlace=f"{settings.url_frontend}/restablecer-password#{crear_token(usuario)}",
    )


def enviar(datos: CorreoRestablecer) -> None:
    """Corre después de responder: si falla, queda en el log."""
    texto = "\n\n".join(
        [
            f"Hola, {datos.nombre}:",
            "Para crear una contraseña nueva en SolarQuote, abre este enlace:",
            datos.enlace,
            f"Funciona una sola vez y vence en {settings.MINUTOS_ENLACE_PASSWORD} minutos.",
            "Si no lo pediste tú, no hagas nada: tu contraseña sigue siendo la misma.",
        ]
    )
    try:
        correo.enviar_correo(
            destinatario=datos.destinatario,
            nombre_destinatario=datos.nombre,
            asunto="Crea una contraseña nueva en SolarQuote",
            texto=texto,
        )
    except (correo.CorreoNoEnviado, correo.CorreoNoConfigurado):
        logger.warning("No salió el correo para restablecer la contraseña del usuario %s", datos.usuario_id)


def restablecer(db: Session, token: str, password_nueva: str) -> None:
    """Guarda la contraseña, desbloquea la cuenta y cierra las sesiones abiertas."""
    try:
        datos = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM], audience=AUDIENCIA)
        usuario_id = int(datos["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError) as error:
        raise EnlaceNoValido() from error

    # Con la fila bloqueada, dos envíos a la vez del mismo enlace no pasan los dos
    usuario = db.scalar(
        select(Usuario)
        .options(lazyload(Usuario.perfil))
        .where(Usuario.id == usuario_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if (
        usuario is None
        or not usuario.activo
        or datos.get("ver") != usuario.version_token
        or datos.get("email") != usuario.email
    ):
        db.rollback()
        raise EnlaceNoValido()

    usuario.password_hash = hash_password(password_nueva)
    usuario.debe_cambiar_password = False
    usuario.intentos_fallidos = 0
    usuario.bloqueado_hasta = None
    usuario.version_token += 1
    db.commit()
