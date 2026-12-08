"""
Edición de una cotización ya emitida, mientras no se haya enviado al
cliente (pedido de Joseph, 7 de diciembre): condiciones (plazo, validez,
garantía, forma de pago, logística) y agregar materiales que no vienen
de la fórmula. Los ítems (L, A, B) no se editan todavía — ver el
comentario en services/cotizacion.py.
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy.orm import Session

from app.models.cotizacion import Cotizacion, EstadoCotizacion, ItemCotizacion, MaterialCotizado, TramoPagoCotizacion
from app.models.material import Material, PrecioMaterial
from app.schemas.cotizacion import CotizacionCondicionesEditar, MaterialCotizadoAgregar, TramoPago
from app.services.cotizacion import (
    CotizacionNoEditable,
    CotizacionNoEncontrada,
    LineaLogisticaFaltante,
    MaterialNoEncontrado,
    MaterialSinPrecioVigente,
    MaterialYaAgregado,
    agregar_material,
    editar_condiciones,
    marcar_enviada,
)
from tests.fabricas import crear_usuario

AYER = datetime.now(timezone.utc) - timedelta(days=1)


def _material(db: Session, codigo: str, precio: Decimal, *, activo: bool = True) -> Material:
    material = Material(codigo=codigo, nombre=codigo, activo=activo)
    db.add(material)
    db.flush()
    if activo:
        db.add(PrecioMaterial(material_id=material.id, precio=precio, vigente_desde=AYER, vigente_hasta=None))
        db.flush()
    return material


def _cotizacion(db: Session, *, con_logistica: bool = True, estado: EstadoCotizacion = EstadoCotizacion.COTIZADA) -> Cotizacion:
    usuario = crear_usuario(db)
    var1650 = _material(db, "VAR1650", Decimal("7.20"))
    materiales = [MaterialCotizado(material_id=var1650.id, cantidad=8, precio_unitario=Decimal("7.20"))]
    if con_logistica:
        log = _material(db, "LOG", Decimal("35.00"))
        materiales.append(MaterialCotizado(material_id=log.id, cantidad=1, precio_unitario=Decimal("35.00")))

    subtotal = sum((m.cantidad * m.precio_unitario for m in materiales), start=Decimal("0"))
    iva_monto = (subtotal * Decimal("15") / 100).quantize(Decimal("0.01"))
    cotizacion = Cotizacion(
        usuario_id=usuario.id,
        cliente_nombre="Cliente de prueba",
        numero_proforma="CT-100-2026",
        estado=estado,
        plazo_dias=20,
        validez_dias=90,
        garantia_anios=10,
        subtotal=subtotal,
        iva_porcentaje=Decimal("15"),
        iva_monto=iva_monto,
        total=subtotal + iva_monto,
        items=[ItemCotizacion(paneles_largo=4, paneles_ancho=3, bloques=1)],
        materiales=materiales,
        pagos=[
            TramoPagoCotizacion(orden=0, nombre="Anticipo", porcentaje=Decimal("30")),
            TramoPagoCotizacion(orden=1, nombre="Entrega", porcentaje=Decimal("70")),
        ],
    )
    db.add(cotizacion)
    db.commit()
    db.refresh(cotizacion)
    return cotizacion


# ─── Condiciones ──────────────────────────────────────────────────────


def test_edita_plazo_validez_garantia(db: Session) -> None:
    cotizacion = _cotizacion(db)
    editada = editar_condiciones(db, cotizacion.id, CotizacionCondicionesEditar(plazo_dias=15, garantia_anios=12))
    assert (editada.plazo_dias, editada.validez_dias, editada.garantia_anios) == (15, 90, 12)


def test_un_campo_no_enviado_queda_igual(db: Session) -> None:
    """A diferencia de CondicionesProforma al confirmar: lo que no se manda NO vuelve al valor de settings."""
    cotizacion = _cotizacion(db)
    editada = editar_condiciones(db, cotizacion.id, CotizacionCondicionesEditar())
    assert (editada.plazo_dias, editada.validez_dias, editada.garantia_anios) == (20, 90, 10)


def test_edita_la_forma_de_pago(db: Session) -> None:
    cotizacion = _cotizacion(db)
    nuevos = [TramoPago(nombre="Anticipo", porcentaje=Decimal("50")), TramoPago(nombre="Entrega", porcentaje=Decimal("50"))]
    editada = editar_condiciones(db, cotizacion.id, CotizacionCondicionesEditar(pagos=nuevos))
    assert [(t.nombre, t.porcentaje) for t in editada.pagos] == [("Anticipo", Decimal("50")), ("Entrega", Decimal("50"))]


def test_logistica_monto_cambia_el_precio_de_la_linea_log_y_recalcula(db: Session) -> None:
    cotizacion = _cotizacion(db)  # VAR1650: 8 × 7.20 = 57.60; LOG: 1 × 35.00 = 35.00 → subtotal 92.60
    editada = editar_condiciones(db, cotizacion.id, CotizacionCondicionesEditar(logistica_monto=Decimal("50.00")))

    log = next(m for m in editada.materiales if m.material.codigo == "LOG")
    assert log.precio_unitario == Decimal("50.00")
    assert editada.subtotal == Decimal("107.60")  # 57.60 + 50.00
    assert editada.iva_monto == Decimal("16.14")  # 107.60 × 0.15
    assert editada.total == Decimal("123.74")


def test_sin_linea_de_logistica_no_se_puede_corregir_el_monto(db: Session) -> None:
    cotizacion = _cotizacion(db, con_logistica=False)
    with pytest.raises(LineaLogisticaFaltante):
        editar_condiciones(db, cotizacion.id, CotizacionCondicionesEditar(logistica_monto=Decimal("50.00")))


def test_cotizacion_inexistente_en_condiciones(db: Session) -> None:
    with pytest.raises(CotizacionNoEncontrada):
        editar_condiciones(db, 999_999, CotizacionCondicionesEditar(plazo_dias=1))


@pytest.mark.parametrize(
    "preparar",
    [
        lambda db, c: setattr(c, "estado", EstadoCotizacion.DESPACHADA),
        lambda db, c: setattr(c, "enviada_at", datetime.now(timezone.utc)),
    ],
    ids=["despachada", "enviada"],
)
def test_no_se_puede_editar_condiciones_de_una_que_ya_avanzo(db: Session, preparar) -> None:
    cotizacion = _cotizacion(db)
    preparar(db, cotizacion)
    db.commit()
    with pytest.raises(CotizacionNoEditable):
        editar_condiciones(db, cotizacion.id, CotizacionCondicionesEditar(plazo_dias=1))


# ─── Agregar materiales ────────────────────────────────────────────────


def test_agrega_un_material_nuevo_y_recalcula(db: Session) -> None:
    cotizacion = _cotizacion(db)  # subtotal 92.60
    extra = _material(db, "REPUESTO", Decimal("10.00"))

    editada = agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=3))

    linea = next(m for m in editada.materiales if m.material_id == extra.id)
    assert (linea.cantidad, linea.precio_unitario) == (3, Decimal("10.00"))
    assert editada.subtotal == Decimal("122.60")  # 92.60 + 3×10.00
    assert editada.total == Decimal("140.99")  # 122.60 × 1.15


def test_agregar_un_material_ya_presente_es_conflicto(db: Session) -> None:
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id
    with pytest.raises(MaterialYaAgregado):
        agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=var1650_id, cantidad=1))


def test_agregar_un_material_inexistente(db: Session) -> None:
    cotizacion = _cotizacion(db)
    with pytest.raises(MaterialNoEncontrado):
        agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=999_999, cantidad=1))


def test_agregar_un_material_sin_precio_vigente(db: Session) -> None:
    cotizacion = _cotizacion(db)
    inactivo = _material(db, "DESCONTINUADO", Decimal("1.00"), activo=False)
    with pytest.raises(MaterialSinPrecioVigente):
        agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=inactivo.id, cantidad=1))


def test_no_se_puede_agregar_material_a_una_ya_enviada(db: Session) -> None:
    cotizacion = _cotizacion(db)
    cotizacion.enviada_at = datetime.now(timezone.utc)
    db.commit()
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    with pytest.raises(CotizacionNoEditable):
        agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=1))


# ─── Marcar enviada ─────────────────────────────────────────────────────


def test_marcar_enviada_pone_la_fecha(db: Session) -> None:
    cotizacion = _cotizacion(db)
    assert cotizacion.enviada_at is None
    editada = marcar_enviada(db, cotizacion.id)
    assert editada.enviada_at is not None


def test_marcar_enviada_es_idempotente(db: Session) -> None:
    cotizacion = _cotizacion(db)
    primera = marcar_enviada(db, cotizacion.id)
    segunda = marcar_enviada(db, cotizacion.id)
    assert primera.enviada_at == segunda.enviada_at


def test_marcar_enviada_cotizacion_inexistente(db: Session) -> None:
    with pytest.raises(CotizacionNoEncontrada):
        marcar_enviada(db, 999_999)
