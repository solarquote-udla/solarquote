"""
Orquestación de cotizaciones (RF-06, SQ-77 parte 3/3).

Junta las dos partes anteriores: resuelve el precio vigente de cada
material activo, llama a calc-service, y persiste la Cotización con
sus ítems (L, A, B) y el desglose (subtotal, IVA, total, y la cantidad
+ precio unitario de cada material) tal como salió de calc-service en
ese momento: es una copia fija y no se recalcula después.
"""

from datetime import date, datetime, time
from decimal import ROUND_HALF_UP, Decimal
from typing import Literal

from sqlalchemy import or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.fechas import ZONA_ECUADOR
from app.core.texto import escapar_comodines_ilike
from app.models.cliente import Cliente
from app.models.cotizacion import Cotizacion, EstadoCotizacion, ItemCotizacion, MaterialCotizado, TramoPagoCotizacion
from app.models.material import Material
from app.models.proyecto import Proyecto
from app.models.usuario import Usuario
from app.schemas.cotizacion import (
    CondicionesProforma,
    CotizacionCondicionesEditar,
    CotizacionCrear,
    ItemCalculoEntrada,
    MaterialCotizadoAgregar,
    MaterialCotizadoCantidadEditar,
    MaterialCotizadoPrecioEditar,
    ResultadoCalculoCotizacion,
)
from app.services.calc_service import calcular_via_calc_service
from app.services.material import CODIGOS_FORMULA, obtener_material, obtener_precios_vigentes
from app.services.proforma import siguiente_numero_proforma
from app.services.proyecto import ClienteNoDisponible, avanzar_a_cotizado

CENTAVOS = Decimal("0.01")

# Cantidad fija de logística por cotización (SQ-76): no escala con L/A/B.
# El monto ya no sale del precio del catálogo (acuerdo con Santi, 27 de
# noviembre: depende del lugar de entrega). Ver `condiciones.logistica_monto`.
CODIGO_LOGISTICA = "LOG"
CANTIDAD_LOGISTICA = 1


class ProyectoNoDisponible(ValueError):
    """El proyecto indicado no existe."""


class CotizacionNoEncontrada(ValueError):
    """No existe una cotización con ese id."""


class CotizacionNoEditable(ValueError):
    """Ya se despachó o ya se envió al cliente: no se puede corregir."""


class CotizacionCancelada(ValueError):
    """Está cancelada: no se envía, no se corrige y no avanza de etapa."""


class CotizacionNoCancelable(ValueError):
    """Ya está instalada: el trabajo terminó."""


class MaterialNoEncontrado(ValueError):
    """No existe un material con ese id."""


class MaterialSinPrecioVigente(ValueError):
    """El material existe pero está inactivo, o no tiene un precio vigente."""


class MaterialYaAgregado(ValueError):
    """Ese material ya está en la cotización; esto no edita una cantidad ya puesta."""


class LineaLogisticaFaltante(ValueError):
    """La cotización no tiene una línea de logística (material LOG) para corregirle el monto."""


class MaterialNoEstaEnCotizacion(ValueError):
    """Ese material no es una línea de esta cotización (para corregir su cantidad o quitarlo)."""


class MaterialNoEliminable(ValueError):
    """La línea es la logística (su monto va en las condiciones) o es el único material que queda."""


class PrecioLogisticaEnCondiciones(ValueError):
    """Se quiso cambiar el precio de la línea LOG por la tabla; su monto va en las condiciones."""


class TotalFueraDeRango(ValueError):
    """Con el precio nuevo, el total ya no cabe en la columna (Numeric(12,2))."""


# Numeric(12,2) de subtotal, iva_monto y total.
TOTAL_MAXIMO = Decimal("9999999999.99")


def tramos_pago_por_defecto() -> list[tuple[str, Decimal]]:
    """Forma de pago de la configuración, cuando la cotización no trae la suya."""
    return [
        ("Anticipo", settings.PROFORMA_PAGO_ANTICIPO_PCT),
        ("Entrega", settings.PROFORMA_PAGO_ENTREGA_PCT),
        ("A 60 días de la entrega", settings.PROFORMA_PAGO_60_DIAS_PCT),
    ]


def crear_cotizacion(
    db: Session,
    datos: CotizacionCrear,
    usuario: Usuario,
    *,
    potencia_kwp: float | None = None,
    total_paneles: int | None = None,
    escalonados: list[dict] | None = None,
) -> tuple[Cotizacion, ResultadoCalculoCotizacion]:
    """
    Calcula y emite la cotización. `potencia_kwp` y `total_paneles` solo
    se conocen cuando sale de un layout (RF-05); el número de proforma se
    asigna aquí, al emitirla.
    """
    cliente: Cliente | None = None
    if datos.cliente_id is not None:
        cliente = db.get(Cliente, datos.cliente_id)
        if cliente is None:
            raise ClienteNoDisponible(f"No existe el cliente {datos.cliente_id}")
        if not cliente.activo:
            raise ClienteNoDisponible(
                f"El cliente {cliente.nombre} está dado de baja y no admite cotizaciones nuevas"
            )

    proyecto: Proyecto | None = None
    if datos.proyecto_id is not None:
        proyecto = db.get(Proyecto, datos.proyecto_id)
        if proyecto is None:
            raise ProyectoNoDisponible(f"No existe el proyecto {datos.proyecto_id}")

    # Los precios se piden solo de los códigos de fórmula que siguen
    # activos: un material de fórmula desactivado queda fuera de las
    # cotizaciones nuevas, igual que uno que no participa del cálculo o
    # uno nuevo sin precio todavía. Ninguno de esos casos debe bloquear
    # una cotización.
    filas = db.query(Material.id, Material.codigo, Material.activo).all()
    material_id_por_codigo = {fila.codigo: fila.id for fila in filas}
    codigos_formula_activos = {fila.codigo for fila in filas if fila.activo and fila.codigo in CODIGOS_FORMULA}

    condiciones = datos.condiciones or CondicionesProforma()
    logistica_monto = (
        condiciones.logistica_monto if condiciones.logistica_monto is not None else settings.PROFORMA_LOGISTICA_MONTO
    )

    precios = obtener_precios_vigentes(db, sorted(codigos_formula_activos))
    # El monto ya no depende de que el catálogo tenga un precio vigente
    # para LOG (ver arriba): depende de que el material exista, igual que
    # antes: si alguna vez se borra del catálogo, una cotización no debe
    # reventar por eso, simplemente queda sin esa línea.
    if CODIGO_LOGISTICA in material_id_por_codigo:
        precios[CODIGO_LOGISTICA] = logistica_monto
    cargos_fijos = {CODIGO_LOGISTICA: CANTIDAD_LOGISTICA} if CODIGO_LOGISTICA in precios else {}

    resultado = calcular_via_calc_service(
        items=[
            ItemCalculoEntrada(
                paneles_largo=item.paneles_largo,
                paneles_ancho=item.paneles_ancho,
                bloques=item.bloques,
            )
            for item in datos.items
        ],
        precios=precios,
        cargos_fijos=cargos_fijos,
        iva_porcentaje=settings.IVA_PORCENTAJE,
        escalonados=escalonados,
    )

    if cliente is not None:
        cliente_nombre = cliente.nombre
        cliente_email = cliente.email
        cliente_telefono = cliente.telefono
    else:
        cliente_nombre = datos.cliente_nombre
        cliente_email = datos.cliente_email
        cliente_telefono = datos.cliente_telefono

    plazo_dias = condiciones.plazo_dias if condiciones.plazo_dias is not None else settings.PROFORMA_PLAZO_DIAS
    validez_dias = condiciones.validez_dias if condiciones.validez_dias is not None else settings.PROFORMA_VALIDEZ_DIAS
    garantia_anios = (
        condiciones.garantia_anios if condiciones.garantia_anios is not None else settings.PROFORMA_GARANTIA_ANIOS
    )
    if condiciones.pagos is not None:
        tramos_pago = [(tramo.nombre, tramo.porcentaje) for tramo in condiciones.pagos]
    else:
        tramos_pago = tramos_pago_por_defecto()

    # Informativo: el precio por Wp que el cliente compara contra el de
    # referencia del mercado. Se calcula, no se edita (SQ-213/Joseph).
    # Es nulo si la cotización no tiene potencia (al vuelo, sin layout).
    precio_wp = (
        (resultado.subtotal / (Decimal(str(potencia_kwp)) * 1000)).quantize(Decimal("0.0001"))
        if potencia_kwp is not None and potencia_kwp > 0
        else None
    )

    cotizacion = Cotizacion(
        numero_proforma=siguiente_numero_proforma(db),
        potencia_kwp=potencia_kwp,
        total_paneles=total_paneles,
        usuario_id=usuario.id,
        cliente_id=datos.cliente_id,
        proyecto_id=datos.proyecto_id,
        cliente_nombre=cliente_nombre,
        cliente_email=cliente_email,
        cliente_telefono=cliente_telefono,
        proyecto_nombre=datos.proyecto_nombre,
        subtotal=resultado.subtotal,
        iva_porcentaje=resultado.iva_porcentaje,
        iva_monto=resultado.iva_monto,
        total=resultado.total,
        plazo_dias=plazo_dias,
        validez_dias=validez_dias,
        garantia_anios=garantia_anios,
        precio_wp=precio_wp,
        pagos=[
            TramoPagoCotizacion(orden=orden, nombre=nombre, porcentaje=porcentaje)
            for orden, (nombre, porcentaje) in enumerate(tramos_pago)
        ],
        items=[
            ItemCotizacion(
                paneles_largo=item.paneles_largo,
                paneles_ancho=item.paneles_ancho,
                bloques=item.bloques,
            )
            for item in datos.items
        ],
        materiales=[
            MaterialCotizado(
                material_id=material_id_por_codigo[codigo],
                cantidad=cantidad,
                cantidad_calculada=cantidad,
                precio_unitario=precios[codigo],
            )
            for codigo, cantidad in resultado.cantidades_totales.items()
        ],
    )
    db.add(cotizacion)

    if proyecto is not None:
        avanzar_a_cotizado(proyecto)

    db.commit()
    db.refresh(cotizacion)

    return cotizacion, resultado


# Edición mientras no se haya enviado (pedido de Joseph, 7 de diciembre)
#
# Mientras una cotización esté en estado "cotizada" y no se haya enviado
# al cliente (`enviada_at`), sus condiciones (plazo, validez, garantía,
# forma de pago, logística) y sus materiales se pueden corregir: todavía
# nadie la tiene en mano. En cuanto se envía, o se despacha, queda fija,
# porque es un documento comercial que el cliente ya vio.
#
# Por ahora NO se pueden editar los ítems (L, A, B): eso implica volver a
# llamar a calc-service con los precios vigentes de hoy y decidir qué
# pasa con los materiales que no vienen de la fórmula (los que agrega
# este mismo módulo) y con potencia_kwp/total_paneles (que no siempre se
# pueden recalcular: una cotización al vuelo no guarda el panel). Queda
# para una revisión aparte.


def _redondear(monto: Decimal) -> Decimal:
    return monto.quantize(CENTAVOS, rounding=ROUND_HALF_UP)


def _bloquear_cotizacion(db: Session, cotizacion_id: int) -> Cotizacion:
    """Bloquea la fila hasta el commit: dos ediciones simultáneas se ordenan en vez de pisarse."""
    cotizacion = db.scalar(
        select(Cotizacion)
        .where(Cotizacion.id == cotizacion_id)
        .with_for_update(of=Cotizacion)
        .execution_options(populate_existing=True)
    )
    if cotizacion is None:
        raise CotizacionNoEncontrada(f"No existe la cotización {cotizacion_id}")
    return cotizacion


def verificar_no_cancelada(cotizacion: Cotizacion) -> None:
    if cotizacion.cancelada_at is not None:
        raise CotizacionCancelada(f"La propuesta {cotizacion.numero_proforma or cotizacion.id} está cancelada.")


def _verificar_editable(cotizacion: Cotizacion) -> None:
    proforma = cotizacion.numero_proforma or cotizacion.id
    if cotizacion.cancelada_at is not None:
        raise CotizacionNoEditable(f"La propuesta {proforma} está cancelada: no se puede corregir.")
    if cotizacion.enviada_at is not None:
        raise CotizacionNoEditable(f"La propuesta {proforma} ya se envió al cliente: no se puede corregir.")
    if cotizacion.estado != EstadoCotizacion.COTIZADA:
        raise CotizacionNoEditable(f"La propuesta {proforma} ya está {cotizacion.estado.value}: no se puede corregir.")


def _recalcular_montos(cotizacion: Cotizacion) -> None:
    """subtotal/iva_monto/total a partir de `cotizacion.materiales`, igual que calc-service (`_redondear` == su `_redondear`)."""
    subtotal = sum((m.cantidad * m.precio_unitario for m in cotizacion.materiales), start=Decimal("0"))
    iva_monto = subtotal * (cotizacion.iva_porcentaje or settings.IVA_PORCENTAJE) / Decimal("100")
    cotizacion.subtotal = _redondear(subtotal)
    cotizacion.iva_monto = _redondear(iva_monto)
    cotizacion.total = _redondear(subtotal + iva_monto)
    if cotizacion.potencia_kwp:
        cotizacion.precio_wp = (cotizacion.subtotal / (cotizacion.potencia_kwp * 1000)).quantize(Decimal("0.0001"))


def editar_condiciones(db: Session, cotizacion_id: int, datos: CotizacionCondicionesEditar) -> Cotizacion:
    """Edición parcial: un campo que no se manda queda como estaba (a diferencia de al confirmar)."""
    cotizacion = _bloquear_cotizacion(db, cotizacion_id)
    _verificar_editable(cotizacion)

    cambios = datos.model_dump(exclude_unset=True, exclude={"logistica_monto", "pagos"})
    for campo, valor in cambios.items():
        setattr(cotizacion, campo, valor)

    if "pagos" in datos.model_fields_set and datos.pagos is not None:
        for tramo in list(cotizacion.pagos):
            db.delete(tramo)
        db.flush()
        cotizacion.pagos = [
            TramoPagoCotizacion(orden=orden, nombre=tramo.nombre, porcentaje=tramo.porcentaje)
            for orden, tramo in enumerate(datos.pagos)
        ]

    if "logistica_monto" in datos.model_fields_set and datos.logistica_monto is not None:
        linea_log = next((m for m in cotizacion.materiales if m.material.codigo == CODIGO_LOGISTICA), None)
        if linea_log is None:
            raise LineaLogisticaFaltante(
                f"La propuesta {cotizacion.numero_proforma or cotizacion.id} no tiene línea de logística para corregir."
            )
        linea_log.precio_unitario = datos.logistica_monto
        _recalcular_montos(cotizacion)

    db.commit()
    db.refresh(cotizacion)
    return cotizacion


def agregar_material(db: Session, cotizacion_id: int, datos: MaterialCotizadoAgregar) -> Cotizacion:
    cotizacion = _bloquear_cotizacion(db, cotizacion_id)
    _verificar_editable(cotizacion)

    if any(m.material_id == datos.material_id for m in cotizacion.materiales):
        raise MaterialYaAgregado(
            f"El material {datos.material_id} ya está en la propuesta {cotizacion.numero_proforma or cotizacion.id}."
        )

    encontrado = obtener_material(db, datos.material_id)
    if encontrado is None:
        raise MaterialNoEncontrado(f"No existe el material {datos.material_id}.")
    material, precio = encontrado
    if not material.activo or precio is None:
        raise MaterialSinPrecioVigente(f"El material {material.codigo} no tiene un precio vigente.")

    cotizacion.materiales.append(
        MaterialCotizado(
            material_id=material.id,
            cantidad=datos.cantidad,
            cantidad_calculada=None,  # agregado a mano: no hay cantidad de fórmula para comparar
            precio_unitario=precio.precio,
        )
    )
    db.flush()
    _recalcular_montos(cotizacion)

    db.commit()
    db.refresh(cotizacion)
    return cotizacion


def _linea_material(cotizacion: Cotizacion, material_id: int) -> MaterialCotizado:
    for linea in cotizacion.materiales:
        if linea.material_id == material_id:
            return linea
    raise MaterialNoEstaEnCotizacion(
        f"El material {material_id} no está en la propuesta {cotizacion.numero_proforma or cotizacion.id}."
    )


def editar_cantidad_material(
    db: Session, cotizacion_id: int, material_id: int, datos: MaterialCotizadoCantidadEditar
) -> Cotizacion:
    """
    Corrige la cantidad de una línea ya puesta (de la fórmula o agregada a
    mano), por ejemplo SOP_V_E en 349 en vez de los 348 que dio la fórmula.
    `cantidad_calculada` no se toca: sigue siendo la de la fórmula, para
    poder mostrar "349 (fórmula: 348)".
    """
    cotizacion = _bloquear_cotizacion(db, cotizacion_id)
    _verificar_editable(cotizacion)
    linea = _linea_material(cotizacion, material_id)

    linea.cantidad = datos.cantidad
    db.flush()
    _recalcular_montos(cotizacion)

    db.commit()
    db.refresh(cotizacion)
    return cotizacion


def editar_precio_material(
    db: Session, cotizacion_id: int, material_id: int, datos: MaterialCotizadoPrecioEditar
) -> Cotizacion:
    """
    Cambia el precio unitario de una línea solo en esta cotización y
    recalcula subtotal, IVA, total y precio por Wp. El precio del catálogo
    queda igual.
    """
    cotizacion = _bloquear_cotizacion(db, cotizacion_id)
    _verificar_editable(cotizacion)
    linea = _linea_material(cotizacion, material_id)

    if linea.material.codigo == CODIGO_LOGISTICA:
        raise PrecioLogisticaEnCondiciones("El monto de la logística se cambia en las condiciones, no en la tabla.")

    linea.precio_unitario = datos.precio_unitario
    _recalcular_montos(cotizacion)
    if cotizacion.total > TOTAL_MAXIMO:
        db.rollback()
        raise TotalFueraDeRango(
            f"Con un precio de {datos.precio_unitario} el total de la propuesta pasa del máximo. Revisa el precio."
        )

    db.commit()
    db.refresh(cotizacion)
    return cotizacion


def quitar_material(db: Session, cotizacion_id: int, material_id: int) -> Cotizacion:
    """
    Quita una línea, agregada a mano o de la fórmula (revisión con Anita
    del 13 de diciembre: nada queda fijo en la tabla). La logística no se
    quita aquí porque su monto se corrige en las condiciones, y la
    propuesta no puede quedarse sin materiales.
    """
    cotizacion = _bloquear_cotizacion(db, cotizacion_id)
    _verificar_editable(cotizacion)
    linea = _linea_material(cotizacion, material_id)

    if linea.material.codigo == CODIGO_LOGISTICA:
        raise MaterialNoEliminable("La logística no se quita de la tabla: su monto se cambia en las condiciones.")
    otros = [m for m in cotizacion.materiales if m is not linea and m.material.codigo != CODIGO_LOGISTICA]
    if not otros:
        raise MaterialNoEliminable("La propuesta tiene que quedar con al menos un material.")

    cotizacion.materiales.remove(linea)
    db.flush()
    _recalcular_montos(cotizacion)

    db.commit()
    db.refresh(cotizacion)
    return cotizacion


def marcar_enviada(db: Session, cotizacion_id: int) -> Cotizacion:
    """
    La pantalla la llama cuando el usuario usa "Enviar por correo" o "Enviar
    por WhatsApp". Idempotente: si ya estaba marcada, no la vuelve a tocar
    (no pisa la fecha del primer envío) ni exige que siga en "cotizada":
    tiene sentido marcarla aunque ya se haya despachado.
    """
    cotizacion = _bloquear_cotizacion(db, cotizacion_id)
    verificar_no_cancelada(cotizacion)
    if cotizacion.enviada_at is None:
        cotizacion.enviada_at = datetime.now(ZONA_ECUADOR)
        db.commit()
        db.refresh(cotizacion)
    return cotizacion


def cancelar_cotizacion(db: Session, cotizacion_id: int, usuario: Usuario) -> Cotizacion:
    """
    Cancela el trabajo sin borrar nada: la proforma, el despacho y la
    recepción siguen en el historial. Se puede en cualquier etapa antes de
    la instalación. Idempotente: no pisa la fecha ni quién la canceló.
    """
    cotizacion = _bloquear_cotizacion(db, cotizacion_id)
    if cotizacion.estado == EstadoCotizacion.INSTALADA:
        raise CotizacionNoCancelable(
            f"La propuesta {cotizacion.numero_proforma or cotizacion.id} ya está instalada: no se puede cancelar."
        )
    if cotizacion.cancelada_at is None:
        cotizacion.cancelada_at = datetime.now(ZONA_ECUADOR)
        cotizacion.cancelada_por_id = usuario.id
        db.commit()
        db.refresh(cotizacion)
    return cotizacion


# Historial (RF-10)


def listar_cotizaciones(
    db: Session,
    *,
    buscar: str | None = None,
    estado: EstadoCotizacion | Literal["cancelada"] | None = None,
    desde: date | None = None,
    hasta: date | None = None,
    pagina: int = 1,
    por_pagina: int = 20,
) -> tuple[list[Cotizacion], int]:
    """
    Listado del historial, del más reciente al más antiguo.

    `buscar` es texto libre contra el nombre del cliente en el snapshot
    (no contra el catálogo `Cliente`): así cubre también las cotizaciones
    hechas al vuelo, sin `cliente_id`. También busca en `numero_proforma`,
    ya que RF-10 pide poder encontrar una cotización por su proforma.
    `desde`/`hasta` filtran por la fecha de emisión (`created_at`),
    inclusive en los dos extremos. Una cancelada solo sale con el filtro
    "cancelada" o sin filtro de estado, no en la etapa a la que llegó.
    """
    query = db.query(Cotizacion)
    if buscar:
        patron = f"%{escapar_comodines_ilike(buscar)}%"
        query = query.filter(
            or_(
                Cotizacion.cliente_nombre.ilike(patron, escape="\\"),
                Cotizacion.numero_proforma.ilike(patron, escape="\\"),
            )
        )
    if estado == "cancelada":
        query = query.filter(Cotizacion.cancelada_at.is_not(None))
    elif estado is not None:
        query = query.filter(Cotizacion.estado == estado, Cotizacion.cancelada_at.is_(None))
    if desde is not None:
        query = query.filter(Cotizacion.created_at >= datetime.combine(desde, time.min, tzinfo=ZONA_ECUADOR))
    if hasta is not None:
        query = query.filter(Cotizacion.created_at <= datetime.combine(hasta, time.max, tzinfo=ZONA_ECUADOR))

    total = query.count()
    cotizaciones = (
        query.order_by(Cotizacion.created_at.desc(), Cotizacion.id.desc())
        .offset((pagina - 1) * por_pagina)
        .limit(por_pagina)
        .all()
    )
    return cotizaciones, total


def obtener_cotizacion(db: Session, cotizacion_id: int) -> Cotizacion | None:
    """Detalle completo de una cotización, con sus ítems, materiales y tramos de pago."""
    return (
        db.query(Cotizacion)
        .options(
            selectinload(Cotizacion.items),
            selectinload(Cotizacion.materiales).selectinload(MaterialCotizado.material),
            selectinload(Cotizacion.pagos),
        )
        .filter(Cotizacion.id == cotizacion_id)
        .one_or_none()
    )
