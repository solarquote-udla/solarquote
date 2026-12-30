"""
Enlace privado para descargar la proforma en PDF, para enviarla por WhatsApp.

WhatsApp no deja adjuntar un archivo desde un enlace wa.me (eso pide la
API de WhatsApp Business), así que el mensaje lleva un enlace de descarga.
El enlace no necesita sesión: es un token firmado con SECRET_KEY que dice
qué cotización es y hasta cuándo vale. Nadie puede armar uno sin la clave,
y cambiar el número de la cotización rompe la firma.

Vence con la validez de la proforma: el último día de la vigencia, a las
23:59 de Ecuador, contado desde la fecha de la proforma. No hace falta
guardarlo en la base: el token lleva todo lo que se necesita.

El token tiene `aud`, así que el login lo rechaza (y este enlace rechaza
los tokens del login): no sirven el uno por el otro.
"""

import re
from datetime import datetime, time, timedelta
from urllib.parse import quote

import jwt
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.fechas import ZONA_ECUADOR
from app.models.cotizacion import Cotizacion
from app.services.cotizacion import CotizacionNoEncontrada, marcar_enviada, obtener_cotizacion, verificar_no_cancelada

AUDIENCIA = "proforma-descarga"
MESES = (
    "enero", "febrero", "marzo", "abril", "mayo", "junio",
    "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)  # fmt: skip


class ProformaVencida(ValueError):
    """La validez de la proforma ya pasó: no tiene sentido mandar el enlace."""


class EnlaceNoValido(ValueError):
    """El token no lo firmó el sistema o le cambiaron algo."""


class EnlaceVencido(ValueError):
    """El token es válido pero la vigencia de la proforma ya terminó."""


def vencimiento(cotizacion: Cotizacion) -> datetime:
    """Último instante de la vigencia, en hora de Ecuador."""
    dias = cotizacion.validez_dias if cotizacion.validez_dias is not None else settings.PROFORMA_VALIDEZ_DIAS
    emitida = cotizacion.created_at.astimezone(ZONA_ECUADOR).date()
    return datetime.combine(emitida + timedelta(days=dias), time(23, 59, 59), tzinfo=ZONA_ECUADOR)


def fecha_corta(momento: datetime) -> str:
    """"14 de enero de 2027"."""
    fecha = momento.astimezone(ZONA_ECUADOR)
    return f"{fecha.day} de {MESES[fecha.month - 1]} de {fecha.year}"


def crear_token(cotizacion: Cotizacion) -> str:
    datos = {"cot": cotizacion.id, "aud": AUDIENCIA, "exp": vencimiento(cotizacion)}
    return jwt.encode(datos, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def leer_token(token: str) -> int:
    """El id de la cotización del enlace. Lanza `EnlaceVencido` o `EnlaceNoValido`."""
    try:
        datos = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM], audience=AUDIENCIA)
    except jwt.ExpiredSignatureError as error:
        raise EnlaceVencido("Este enlace ya venció.") from error
    except jwt.InvalidTokenError as error:
        raise EnlaceNoValido("Este enlace no es válido.") from error
    if not isinstance(datos.get("cot"), int):
        raise EnlaceNoValido("Este enlace no es válido.")
    return datos["cot"]


def telefono_whatsapp(telefono: str | None) -> str | None:
    """
    El número como lo pide wa.me, solo dígitos y con el código de país. La
    misma regla que `telefonoWhatsapp` del frontend: 0 inicial → 593; 9
    dígitos que empiezan en 9 → 593 delante; 11 dígitos o más, tal cual.
    Otro formato no dice de qué país es: None.
    """
    digitos = re.sub(r"\D", "", telefono or "")
    if digitos.startswith("0"):
        return f"593{digitos[1:]}"
    if len(digitos) == 9 and digitos.startswith("9"):
        return f"593{digitos}"
    if len(digitos) >= 11:
        return digitos
    return None


def mensaje_whatsapp(cotizacion: Cotizacion, enlace: str, vence: datetime) -> str:
    numero = cotizacion.numero_proforma or f"#{cotizacion.id}"
    return (
        f"Estimado/a {cotizacion.cliente_nombre}: adjunto la proforma {numero} solicitada. "
        f"Puede descargarla en PDF aquí: {enlace}\n"
        f"El enlace funciona hasta el {fecha_corta(vence)}, igual que la vigencia de la proforma."
    )


def preparar_envio_whatsapp(db: Session, cotizacion_id: int, url_base: str) -> dict:
    """
    Arma el enlace de descarga, el mensaje y el enlace de wa.me, y marca la
    cotización como enviada. `url_base` es la dirección pública del backend.
    Lanza `CotizacionNoEncontrada`, `CotizacionCancelada` o `ProformaVencida`.
    """
    cotizacion = obtener_cotizacion(db, cotizacion_id)
    if cotizacion is None:
        raise CotizacionNoEncontrada(f"No existe la cotización {cotizacion_id}")
    verificar_no_cancelada(cotizacion)
    vence = vencimiento(cotizacion)
    if vence < datetime.now(ZONA_ECUADOR):
        raise ProformaVencida(
            f"La proforma venció el {fecha_corta(vence)}. Haz una cotización nueva para enviarla."
        )

    enlace = f"{url_base.rstrip('/')}/api/proformas/{crear_token(cotizacion)}"
    mensaje = mensaje_whatsapp(cotizacion, enlace, vence)
    numero = telefono_whatsapp(cotizacion.cliente_telefono)
    cotizacion = marcar_enviada(db, cotizacion_id)
    return {
        "cotizacion": cotizacion,
        "enlace": enlace,
        "vence": vence,
        "mensaje": mensaje,
        "telefono": numero,
        # Sin un número reconocible, WhatsApp pide elegir el chat a mano.
        "whatsapp_url": f"https://wa.me/{numero or ''}?text={quote(mensaje)}",
    }
