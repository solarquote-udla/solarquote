"""
Envío de correos desde el sistema, con la API de Brevo.

Railway no deja salir conexiones SMTP (puertos 25, 465 y 587) en los
planes Free y Hobby, así que el correo va por HTTPS a la API de Brevo,
que en su plan gratis permite 300 correos al día. La clave y el
remitente van en las variables de Railway, nunca en el repositorio. El
remitente tiene que estar verificado en Brevo (Senders, domains & IPs).

Sin `CORREO_BREVO_API_KEY` o sin `CORREO_REMITENTE`, enviar responde 503 y
el resto del sistema funciona igual, como pasa con la carga de bocetos sin
`IA_SERVICE_SECRET`.
"""

import base64
import logging
import re
from dataclasses import dataclass
from html import escape

import httpx

from app.core.config import settings

URL_BREVO = "https://api.brevo.com/v3/smtp/email"
TIMEOUT_SEGUNDOS = 20.0
URL_EN_TEXTO = r"https?://[^\s<]*[^\s<.,;:)]"
ENLACE_HTML = r'<a href="\g<0>">\g<0></a>'
# Lo que ve el usuario cuando Brevo falla. El detalle de Brevo va al log:
# puede traer datos de la cuenta y no le sirve a quien envía.
MENSAJE_NO_ENVIADO = "No se pudo enviar el correo. Inténtalo de nuevo en unos minutos."

logger = logging.getLogger(__name__)


class CorreoNoConfigurado(Exception):
    """Faltan la clave de Brevo o el remitente en las variables del servidor."""


class CorreoNoEnviado(Exception):
    """Brevo no respondió o rechazó el correo."""


@dataclass(frozen=True)
class Adjunto:
    nombre: str
    contenido: bytes


def correo_configurado() -> bool:
    return bool(settings.CORREO_BREVO_API_KEY and settings.CORREO_REMITENTE)


def _html(texto: str) -> str:
    """El mismo texto en HTML: cada párrafo en su <p>, sin estilos y con los enlaces activos."""
    parrafos = [escape(p.strip()).replace("\n", "<br>") for p in texto.split("\n\n") if p.strip()]
    return "".join(f"<p>{re.sub(URL_EN_TEXTO, ENLACE_HTML, p)}</p>" for p in parrafos)


def enviar_correo(
    *,
    destinatario: str,
    nombre_destinatario: str,
    asunto: str,
    texto: str,
    adjuntos: list[Adjunto] | None = None,
) -> str:
    """Envía el correo y devuelve el id que le dio Brevo."""
    if not correo_configurado():
        raise CorreoNoConfigurado(
            "El envío por correo no está configurado en el servidor (faltan CORREO_BREVO_API_KEY o CORREO_REMITENTE)."
        )

    cuerpo = {
        "sender": {"email": settings.CORREO_REMITENTE, "name": settings.CORREO_REMITENTE_NOMBRE[:70]},
        "to": [{"email": destinatario, "name": nombre_destinatario[:70]}],
        "subject": asunto,
        "textContent": texto,
        "htmlContent": _html(texto),
    }
    if adjuntos:
        cuerpo["attachment"] = [
            {"name": adjunto.nombre, "content": base64.b64encode(adjunto.contenido).decode("ascii")}
            for adjunto in adjuntos
        ]
    responder_a = settings.CORREO_RESPONDER_A or settings.HEXTRUCTURE_CORREO
    if responder_a:
        cuerpo["replyTo"] = {"email": responder_a}

    try:
        respuesta = httpx.post(
            URL_BREVO,
            json=cuerpo,
            headers={"api-key": settings.CORREO_BREVO_API_KEY, "accept": "application/json"},
            timeout=TIMEOUT_SEGUNDOS,
        )
    except httpx.RequestError as exc:
        logger.warning("Sin conexión con Brevo: %s", exc)
        raise CorreoNoEnviado(MENSAJE_NO_ENVIADO) from exc

    if respuesta.status_code not in (201, 202):
        logger.warning("Brevo rechazó el correo (%s): %s", respuesta.status_code, respuesta.text[:500])
        raise CorreoNoEnviado(MENSAJE_NO_ENVIADO)
    return respuesta.json().get("messageId", "")
