"""
Endpoints de cotización.

  POST /api/cotizaciones          → crea una cotización, calculando el
                                     desglose de materiales contra calc-service
  GET  /api/cotizaciones          → historial, con filtros y paginación (RF-10)
  GET  /api/cotizaciones/{id}     → detalle completo de una cotización (RF-10)
  PATCH /api/cotizaciones/{id}/materiales/{material_id}/precio
                                   → precio unitario de una línea, solo en esta cotización
  POST /api/cotizaciones/{id}/cancelar → deja de avanzar, pero queda en el historial
  POST /api/cotizaciones/{id}/enviar-correo → proforma en PDF al correo del cliente
  POST /api/cotizaciones/{id}/enlace-whatsapp → enlace de descarga y mensaje para WhatsApp

Crear exige poder cotizar (lo mismo que generar un layout o cargar un
boceto); el historial exige el permiso del menú CÁLCULO > Historial, o
GENERAR_LAYOUT (quien genera layouts retoma sus propios proyectos desde
ahí), la misma regla que la ruta /historial del frontend. Los documentos
de la proforma (RF-07) se descargan con el mismo permiso que el detalle:
es la misma información, solo que en Excel o PDF.
"""

from datetime import date
from typing import Literal
from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.dependencies import requiere_permiso
from app.core.permisos import Permiso
from app.models.cotizacion import Cotizacion, EstadoCotizacion
from app.models.usuario import Usuario
from app.schemas.cotizacion import (
    CotizacionCondicionesEditar,
    CotizacionCrear,
    CotizacionDetalleLeer,
    CotizacionesPaginaLeer,
    CotizacionLeer,
    CotizacionResumenLeer,
    EnlaceWhatsappLeer,
    EnvioCorreoProforma,
    ItemCotizacionLeer,
    MaterialCotizadoAgregar,
    MaterialCotizadoCantidadEditar,
    MaterialCotizadoLeer,
    MaterialCotizadoPrecioEditar,
    ResultadoCalculoCotizacion,
    TramoPagoLeer,
)
from app.services import cotizacion as servicio
from app.services import documentos, documentos_pdf, enlace_proforma, envio_proforma
from app.services.calc_service import CalcServiceError
from app.services.correo import CorreoNoConfigurado, CorreoNoEnviado
from app.services.cotizacion import (
    CotizacionCancelada,
    CotizacionNoCancelable,
    CotizacionNoEditable,
    CotizacionNoEncontrada,
    LineaLogisticaFaltante,
    MaterialNoEliminable,
    MaterialNoEncontrado,
    MaterialNoEstaEnCotizacion,
    MaterialSinPrecioVigente,
    MaterialYaAgregado,
    PrecioLogisticaEnCondiciones,
    ProyectoNoDisponible,
    TotalFueraDeRango,
)
from app.services.material import PrecioVigenteFaltante
from app.services.proyecto import ClienteNoDisponible

puede_cotizar = requiere_permiso(Permiso.GENERAR_LAYOUT, Permiso.CARGAR_BOCETO)
puede_ver_historial = requiere_permiso(Permiso.HISTORIAL, Permiso.GENERAR_LAYOUT)

TIPOS_MEDIO_PROFORMA = {
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "pdf": "application/pdf",
}

router = APIRouter(prefix="/api/cotizaciones", tags=["Cotización"])

POR_PAGINA_MAXIMO = 100


def _respuesta(cotizacion: Cotizacion, calculo: ResultadoCalculoCotizacion) -> CotizacionLeer:
    return CotizacionLeer(
        id=cotizacion.id,
        numero_proforma=cotizacion.numero_proforma,
        estado=cotizacion.estado,
        cliente_id=cotizacion.cliente_id,
        cliente_nombre=cotizacion.cliente_nombre,
        cliente_email=cotizacion.cliente_email,
        cliente_telefono=cotizacion.cliente_telefono,
        proyecto_id=cotizacion.proyecto_id,
        proyecto_nombre=cotizacion.proyecto_nombre,
        created_at=cotizacion.created_at,
        updated_at=cotizacion.updated_at,
        calculo=calculo,
    )


def _detalle(cotizacion: Cotizacion) -> CotizacionDetalleLeer:
    return CotizacionDetalleLeer(
        id=cotizacion.id,
        numero_proforma=cotizacion.numero_proforma,
        estado=cotizacion.estado,
        enviada_at=cotizacion.enviada_at,
        cancelada_at=cotizacion.cancelada_at,
        cliente_id=cotizacion.cliente_id,
        cliente_nombre=cotizacion.cliente_nombre,
        cliente_email=cotizacion.cliente_email,
        cliente_telefono=cotizacion.cliente_telefono,
        proyecto_id=cotizacion.proyecto_id,
        proyecto_nombre=cotizacion.proyecto_nombre,
        subtotal=cotizacion.subtotal,
        iva_porcentaje=cotizacion.iva_porcentaje,
        iva_monto=cotizacion.iva_monto,
        total=cotizacion.total,
        plazo_dias=cotizacion.plazo_dias,
        validez_dias=cotizacion.validez_dias,
        garantia_anios=cotizacion.garantia_anios,
        pagos=[TramoPagoLeer.model_validate(tramo) for tramo in cotizacion.pagos],
        precio_wp=cotizacion.precio_wp,
        created_at=cotizacion.created_at,
        updated_at=cotizacion.updated_at,
        items=[ItemCotizacionLeer.model_validate(item) for item in cotizacion.items],
        materiales=[
            MaterialCotizadoLeer(
                material_id=m.material_id,
                codigo=m.material.codigo,
                nombre=m.material.nombre,
                unidad=m.material.unidad,
                cantidad=m.cantidad,
                cantidad_calculada=m.cantidad_calculada,
                precio_unitario=m.precio_unitario,
            )
            for m in cotizacion.materiales
        ],
    )


@router.post(
    "",
    response_model=CotizacionLeer,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(puede_cotizar)],
)
def crear(
    datos: CotizacionCrear,
    db: Session = Depends(get_db),
    usuario: Usuario = Depends(puede_cotizar),
) -> CotizacionLeer:
    try:
        cotizacion, calculo = servicio.crear_cotizacion(db, datos, usuario)
    except ClienteNoDisponible as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    except ProyectoNoDisponible as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    except PrecioVigenteFaltante as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    except CalcServiceError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc))

    return _respuesta(cotizacion, calculo)


@router.get("", response_model=CotizacionesPaginaLeer, dependencies=[Depends(puede_ver_historial)])
def listar(
    buscar: str | None = Query(default=None, description="Texto libre contra el cliente o el número de proforma"),
    estado: EstadoCotizacion | Literal["cancelada"] | None = Query(default=None),
    desde: date | None = Query(default=None, description="Emitidas desde esta fecha, inclusive"),
    hasta: date | None = Query(default=None, description="Emitidas hasta esta fecha, inclusive"),
    pagina: int = Query(default=1, ge=1),
    por_pagina: int = Query(default=20, ge=1, le=POR_PAGINA_MAXIMO),
    db: Session = Depends(get_db),
) -> CotizacionesPaginaLeer:
    cotizaciones, total = servicio.listar_cotizaciones(
        db,
        buscar=buscar,
        estado=estado,
        desde=desde,
        hasta=hasta,
        pagina=pagina,
        por_pagina=por_pagina,
    )
    return CotizacionesPaginaLeer(
        resultados=[CotizacionResumenLeer.model_validate(c) for c in cotizaciones],
        total=total,
        pagina=pagina,
        por_pagina=por_pagina,
        total_paginas=max(1, -(-total // por_pagina)),  # división entera hacia arriba
    )


@router.get("/{cotizacion_id}", response_model=CotizacionDetalleLeer, dependencies=[Depends(puede_ver_historial)])
def detalle(cotizacion_id: int, db: Session = Depends(get_db)) -> CotizacionDetalleLeer:
    return _detalle(_obtener_o_404(db, cotizacion_id))


def _obtener_o_404(db: Session, cotizacion_id: int) -> Cotizacion:
    cotizacion = servicio.obtener_cotizacion(db, cotizacion_id)
    if cotizacion is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=f"No existe la cotización {cotizacion_id}"
        )
    return cotizacion


def _respuesta_proforma(cotizacion: Cotizacion, extension: str, contenido: bytes) -> Response:
    return Response(
        content=contenido,
        media_type=TIPOS_MEDIO_PROFORMA[extension],
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(documentos.nombre_archivo(cotizacion, extension))}"
        },
    )


@router.get("/{cotizacion_id}/proforma.xlsx", dependencies=[Depends(puede_ver_historial)])
def proforma_excel(cotizacion_id: int, db: Session = Depends(get_db)) -> Response:
    """Proforma en Excel: mismas cantidades que el PDF, en hoja de cálculo editable."""
    cotizacion = _obtener_o_404(db, cotizacion_id)
    return _respuesta_proforma(cotizacion, "xlsx", documentos.generar_excel(cotizacion))


@router.get("/{cotizacion_id}/proforma.pdf", dependencies=[Depends(puede_ver_historial)])
def proforma_pdf(cotizacion_id: int, db: Session = Depends(get_db)) -> Response:
    """Proforma en PDF: la que se envía al cliente por correo o WhatsApp."""
    cotizacion = _obtener_o_404(db, cotizacion_id)
    return _respuesta_proforma(cotizacion, "pdf", documentos_pdf.generar_pdf(cotizacion))


# Edición mientras no se haya enviado


@router.patch("/{cotizacion_id}/condiciones", response_model=CotizacionDetalleLeer, dependencies=[Depends(puede_cotizar)])
def editar_condiciones(
    cotizacion_id: int, datos: CotizacionCondicionesEditar, db: Session = Depends(get_db)
) -> CotizacionDetalleLeer:
    """
    Corrige plazo, validez, garantía, forma de pago o el monto de
    logística de una cotización ya emitida. 409 si ya se envió o ya se
    despachó; 422 si no tiene línea de logística y se manda `logistica_monto`.
    """
    try:
        cotizacion = servicio.editar_condiciones(db, cotizacion_id, datos)
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionNoEditable as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except LineaLogisticaFaltante as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error
    return _detalle(cotizacion)


@router.post(
    "/{cotizacion_id}/materiales",
    response_model=CotizacionDetalleLeer,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(puede_cotizar)],
)
def agregar_material(
    cotizacion_id: int, datos: MaterialCotizadoAgregar, db: Session = Depends(get_db)
) -> CotizacionDetalleLeer:
    """
    Agrega un material que no viene de la fórmula (ej. un repuesto) a una
    cotización ya emitida. 404 si la cotización o el material no existen,
    409 si ya se envió/despachó o si el material ya está en la propuesta,
    422 si el material no tiene precio vigente.
    """
    try:
        cotizacion = servicio.agregar_material(db, cotizacion_id, datos)
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionNoEditable as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except MaterialNoEncontrado as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except MaterialYaAgregado as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except MaterialSinPrecioVigente as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error
    return _detalle(cotizacion)


@router.patch(
    "/{cotizacion_id}/materiales/{material_id}",
    response_model=CotizacionDetalleLeer,
    dependencies=[Depends(puede_cotizar)],
)
def editar_cantidad_material(
    cotizacion_id: int, material_id: int, datos: MaterialCotizadoCantidadEditar, db: Session = Depends(get_db)
) -> CotizacionDetalleLeer:
    """
    Corrige la cantidad de una línea ya puesta (de la fórmula o agregada a
    mano), por ejemplo SOP_V_E en 349 en vez de los 348 que dio la fórmula. 404
    si la cotización o la línea no existen, 409 si ya se envió/despachó.
    """
    try:
        cotizacion = servicio.editar_cantidad_material(db, cotizacion_id, material_id, datos)
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionNoEditable as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except MaterialNoEstaEnCotizacion as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    return _detalle(cotizacion)


@router.patch(
    "/{cotizacion_id}/materiales/{material_id}/precio",
    response_model=CotizacionDetalleLeer,
    dependencies=[Depends(puede_cotizar)],
)
def editar_precio_material(
    cotizacion_id: int, material_id: int, datos: MaterialCotizadoPrecioEditar, db: Session = Depends(get_db)
) -> CotizacionDetalleLeer:
    """
    Cambia el precio unitario de una línea solo en esta cotización; el
    catálogo no cambia. 404 si la cotización o la línea no existen, 409 si
    ya se envió/despachó o si la línea es la logística (su monto va en las
    condiciones), 422 si el precio no es válido o deja el total fuera de rango.
    """
    try:
        cotizacion = servicio.editar_precio_material(db, cotizacion_id, material_id, datos)
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionNoEditable as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except MaterialNoEstaEnCotizacion as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except PrecioLogisticaEnCondiciones as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except TotalFueraDeRango as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error
    return _detalle(cotizacion)


@router.delete(
    "/{cotizacion_id}/materiales/{material_id}",
    response_model=CotizacionDetalleLeer,
    dependencies=[Depends(puede_cotizar)],
)
def quitar_material(cotizacion_id: int, material_id: int, db: Session = Depends(get_db)) -> CotizacionDetalleLeer:
    """
    Quita una línea, de la fórmula o agregada a mano. 404 si la cotización
    o la línea no existen, 409 si ya se envió/despachó, si la línea es la
    logística o si es el único material que queda.
    """
    try:
        cotizacion = servicio.quitar_material(db, cotizacion_id, material_id)
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionNoEditable as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except MaterialNoEstaEnCotizacion as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except MaterialNoEliminable as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    return _detalle(cotizacion)


@router.post("/{cotizacion_id}/enviada", response_model=CotizacionDetalleLeer, dependencies=[Depends(puede_ver_historial)])
def marcar_enviada(cotizacion_id: int, db: Session = Depends(get_db)) -> CotizacionDetalleLeer:
    """
    La pantalla la llama al usar "Enviar por correo" o "Enviar por
    WhatsApp": de ahí en más la cotización ya no se puede corregir.
    Idempotente.
    """
    try:
        cotizacion = servicio.marcar_enviada(db, cotizacion_id)
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionCancelada as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    return _detalle(cotizacion)


@router.post("/{cotizacion_id}/cancelar", response_model=CotizacionDetalleLeer)
def cancelar(
    cotizacion_id: int, db: Session = Depends(get_db), usuario: Usuario = Depends(puede_cotizar)
) -> CotizacionDetalleLeer:
    """
    Cancela la propuesta: ya no se envía, no se corrige y no se despacha,
    pero queda en el historial. 404 si no existe, 409 si ya está instalada.
    """
    try:
        cotizacion = servicio.cancelar_cotizacion(db, cotizacion_id, usuario)
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionNoCancelable as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    return _detalle(cotizacion)


@router.post(
    "/{cotizacion_id}/enviar-correo", response_model=CotizacionDetalleLeer, dependencies=[Depends(puede_ver_historial)]
)
def enviar_correo(
    cotizacion_id: int, datos: EnvioCorreoProforma | None = None, db: Session = Depends(get_db)
) -> CotizacionDetalleLeer:
    """
    Envía la proforma en PDF al correo del cliente y la marca como enviada.
    Sirve también para reenviarla desde el historial. 404 si no existe,
    409 si está cancelada, 422 si no hay a qué correo enviarla, 503 si el correo no está
    configurado en el servidor, 502 si el servicio de correo falla.
    """
    datos = datos or EnvioCorreoProforma()
    try:
        cotizacion = envio_proforma.enviar_por_correo(
            db, cotizacion_id, destinatario=datos.destinatario, mensaje=datos.mensaje
        )
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except CotizacionCancelada as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    except envio_proforma.ClienteSinCorreo as error:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(error)) from error
    except CorreoNoConfigurado as error:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(error)) from error
    except CorreoNoEnviado as error:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(error)) from error
    return _detalle(cotizacion)


@router.post(
    "/{cotizacion_id}/enlace-whatsapp", response_model=EnlaceWhatsappLeer, dependencies=[Depends(puede_ver_historial)]
)
def enlace_whatsapp(cotizacion_id: int, request: Request, db: Session = Depends(get_db)) -> EnlaceWhatsappLeer:
    """
    Enlace privado de descarga del PDF, el mensaje para el cliente y el
    enlace de wa.me con ese mensaje. Marca la cotización como enviada.
    Sirve también para reenviarla desde el historial. 404 si no existe,
    409 si la proforma ya venció o está cancelada.
    """
    try:
        envio = enlace_proforma.preparar_envio_whatsapp(
            db, cotizacion_id, settings.BACKEND_URL_PUBLICA or str(request.base_url)
        )
    except CotizacionNoEncontrada as error:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(error)) from error
    except (CotizacionCancelada, enlace_proforma.ProformaVencida) as error:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(error)) from error
    return EnlaceWhatsappLeer(**{**envio, "cotizacion": _detalle(envio["cotizacion"])})
