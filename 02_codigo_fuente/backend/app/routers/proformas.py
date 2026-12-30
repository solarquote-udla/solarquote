"""
Descarga pública de la proforma en PDF, desde el enlace que va por WhatsApp.

  GET /api/proformas/{token} → el PDF, sin iniciar sesión

Quien abre el enlace es el cliente, desde el celular, no un usuario del
sistema: por eso no pide sesión y los errores salen como una página
corta, no como JSON. El token dice qué cotización es y hasta cuándo vale
(ver services/enlace_proforma.py).
"""

from html import escape
from urllib.parse import quote

from fastapi import APIRouter, Depends, Response, status
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.services import documentos, documentos_pdf, enlace_proforma
from app.services.cotizacion import obtener_cotizacion

router = APIRouter(prefix="/api/proformas", tags=["Cotización"])


def _pagina(titulo: str, texto: str, codigo: int) -> HTMLResponse:
    html = (
        '<!doctype html><html lang="es"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        f"<title>{escape(titulo)}</title></head>"
        '<body style="font-family: Arial, sans-serif; max-width: 32rem; margin: 3rem auto; padding: 0 1rem;">'
        f'<h1 style="font-size: 1.25rem; color: #F57E00;">{escape(titulo)}</h1>'
        f"<p>{escape(texto)}</p></body></html>"
    )
    return HTMLResponse(html, status_code=codigo)


@router.get("/{token}", response_class=Response)
def descargar(token: str, db: Session = Depends(get_db)) -> Response:
    try:
        cotizacion_id = enlace_proforma.leer_token(token)
    except enlace_proforma.EnlaceVencido:
        return _pagina(
            "Este enlace ya venció",
            "La vigencia de la proforma terminó. Pida a HEXtructure una proforma actualizada.",
            status.HTTP_410_GONE,
        )
    except enlace_proforma.EnlaceNoValido:
        return _pagina(
            "Enlace no válido",
            "Revise que el enlace esté completo, tal como llegó en el mensaje.",
            status.HTTP_404_NOT_FOUND,
        )

    cotizacion = obtener_cotizacion(db, cotizacion_id)
    if cotizacion is None:
        return _pagina(
            "Proforma no disponible",
            "Esta proforma ya no está en el sistema. Pida a HEXtructure que se la envíe de nuevo.",
            status.HTTP_404_NOT_FOUND,
        )

    if cotizacion.cancelada_at is not None:
        return _pagina(
            "Proforma cancelada",
            "Esta proforma ya no está vigente. Si todavía le interesa, pida a HEXtructure una nueva.",
            status.HTTP_410_GONE,
        )

    nombre = quote(documentos.nombre_archivo(cotizacion, "pdf"))
    return Response(
        content=documentos_pdf.generar_pdf(cotizacion),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename*=UTF-8''{nombre}",
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex",
        },
    )
