"""
Envío de la proforma al cliente por correo, con el PDF adjunto.

Se puede enviar las veces que haga falta: el historial la reenvía con el
mismo endpoint. El primer envío marca la cotización como enviada (desde
ahí ya no se corrige), igual que antes al usar el botón de la pantalla.
"""

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.cotizacion import Cotizacion
from app.services import correo, documentos, documentos_pdf
from app.services.cotizacion import CotizacionNoEncontrada, marcar_enviada, obtener_cotizacion, verificar_no_cancelada


class ClienteSinCorreo(ValueError):
    """La cotización no tiene correo del cliente y no se mandó otro."""


def numero(cotizacion: Cotizacion) -> str:
    return cotizacion.numero_proforma or f"#{cotizacion.id}"


def asunto_correo(cotizacion: Cotizacion) -> str:
    return f"Cotización {numero(cotizacion)} - HEXtructure"


def mensaje_correo(cotizacion: Cotizacion) -> str:
    """El saludo de usted que pidió Santi, con la firma de HEXtructure si está configurada."""
    firma = [
        dato
        for dato in (
            settings.HEXTRUCTURE_REPRESENTANTE,
            settings.HEXTRUCTURE_RAZON_SOCIAL,
            settings.HEXTRUCTURE_TELEFONO,
        )
        if dato
    ]
    partes = [
        f"Estimado/a {cotizacion.cliente_nombre}:",
        f"Adjunto la proforma {numero(cotizacion)} solicitada.",
        "\n".join(["Saludos,", *firma]),
    ]
    return "\n\n".join(partes)


def enviar_por_correo(
    db: Session, cotizacion_id: int, *, destinatario: str | None = None, mensaje: str | None = None
) -> Cotizacion:
    """
    Envía la proforma en PDF al correo del cliente, o a `destinatario` si
    se manda otro. `mensaje` reemplaza el texto del correo. Lanza
    `CotizacionNoEncontrada`, `CotizacionCancelada`, `ClienteSinCorreo` o los
    errores de `services.correo` (no configurado, no enviado).
    """
    cotizacion = obtener_cotizacion(db, cotizacion_id)
    if cotizacion is None:
        raise CotizacionNoEncontrada(f"No existe la cotización {cotizacion_id}")
    verificar_no_cancelada(cotizacion)
    para = destinatario or cotizacion.cliente_email
    if not para:
        raise ClienteSinCorreo("El cliente no tiene correo registrado: agrégalo en Clientes o escribe uno para este envío.")

    correo.enviar_correo(
        destinatario=para,
        nombre_destinatario=cotizacion.cliente_nombre,
        asunto=asunto_correo(cotizacion),
        texto=mensaje.strip() if mensaje and mensaje.strip() else mensaje_correo(cotizacion),
        adjuntos=[
            correo.Adjunto(documentos.nombre_archivo(cotizacion, "pdf"), documentos_pdf.generar_pdf(cotizacion))
        ],
    )
    return marcar_enviada(db, cotizacion_id)
