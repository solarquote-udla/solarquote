"""
Edición de una cotización ya emitida, mientras no se haya enviado al
cliente (pedido de Joseph, 7 de diciembre): condiciones (plazo, validez,
garantía, forma de pago, logística) y agregar materiales que no vienen
de la fórmula. Los ítems (L, A, B) no se editan todavía (ver el
comentario en services/cotizacion.py).
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.models.cotizacion import Cotizacion, EstadoCotizacion, ItemCotizacion, MaterialCotizado, TramoPagoCotizacion
from app.models.material import Material, PrecioMaterial
from app.schemas.cotizacion import (
    MAXIMO_CANTIDAD_MATERIAL,
    CotizacionCondicionesEditar,
    MaterialCotizadoAgregar,
    PRECIO_UNITARIO_MAXIMO,
    MaterialCotizadoCantidadEditar,
    MaterialCotizadoPrecioEditar,
    TramoPago,
)
from app.services.cotizacion import (
    CotizacionNoEditable,
    CotizacionNoEncontrada,
    LineaLogisticaFaltante,
    MaterialNoEliminable,
    MaterialNoEncontrado,
    MaterialNoEstaEnCotizacion,
    MaterialSinPrecioVigente,
    MaterialYaAgregado,
    PrecioLogisticaEnCondiciones,
    TotalFueraDeRango,
    agregar_material,
    editar_cantidad_material,
    editar_precio_material,
    editar_condiciones,
    marcar_enviada,
    quitar_material,
)
from app.core.permisos import Permiso
from tests.fabricas import crear_usuario, perfil_personalizado
from tests.test_varios_inversores import _cabecera, api  # noqa: F401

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
    materiales = [
        MaterialCotizado(material_id=var1650.id, cantidad=8, cantidad_calculada=8, precio_unitario=Decimal("7.20"))
    ]
    if con_logistica:
        log = _material(db, "LOG", Decimal("35.00"))
        materiales.append(
            MaterialCotizado(material_id=log.id, cantidad=1, cantidad_calculada=1, precio_unitario=Decimal("35.00"))
        )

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


# Condiciones


def test_edita_plazo_validez_garantia(db: Session) -> None:
    cotizacion = _cotizacion(db)
    editada = editar_condiciones(db, cotizacion.id, CotizacionCondicionesEditar(plazo_dias=15, garantia_anios=12))
    assert (editada.plazo_dias, editada.validez_dias, editada.garantia_anios) == (15, 90, 12)


@pytest.mark.parametrize(
    "campos",
    [{"plazo_dias": 450}, {"validez_dias": 181}, {"garantia_anios": 26}, {"plazo_dias": -1}],
)
def test_condiciones_fuera_de_rango_se_rechazan_al_editar(campos: dict) -> None:
    # Revisión del 9 de diciembre: se aceptaba un plazo de 450 días
    with pytest.raises(ValidationError):
        CotizacionCondicionesEditar(**campos)
    CotizacionCondicionesEditar(plazo_dias=365, validez_dias=180, garantia_anios=25)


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


# Agregar materiales


def test_agrega_un_material_nuevo_y_recalcula(db: Session) -> None:
    cotizacion = _cotizacion(db)  # subtotal 92.60
    extra = _material(db, "REPUESTO", Decimal("10.00"))

    editada = agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=3))

    linea = next(m for m in editada.materiales if m.material_id == extra.id)
    assert (linea.cantidad, linea.cantidad_calculada, linea.precio_unitario) == (3, None, Decimal("10.00"))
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


def test_agregar_material_con_cantidad_fuera_de_rango_es_422_no_500(db: Session) -> None:
    """
    Sin tope, una cantidad fuera del rango de `Integer` revienta el INSERT
    con un 500 (NumericValueOutOfRange) en vez de rechazarse en la validación.
    """
    with pytest.raises(ValidationError):
        MaterialCotizadoAgregar(material_id=1, cantidad=MAXIMO_CANTIDAD_MATERIAL + 1)
    # El límite en sí no se rechaza
    MaterialCotizadoAgregar(material_id=1, cantidad=MAXIMO_CANTIDAD_MATERIAL)


def test_no_se_puede_agregar_material_a_una_ya_enviada(db: Session) -> None:
    cotizacion = _cotizacion(db)
    cotizacion.enviada_at = datetime.now(timezone.utc)
    db.commit()
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    with pytest.raises(CotizacionNoEditable):
        agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=1))


# Editar cantidad


def test_edita_la_cantidad_de_un_material_de_formula_y_recalcula(db: Session) -> None:
    cotizacion = _cotizacion(db)  # VAR1650: 8 × 7.20 = 57.60; LOG: 1 × 35.00 = 35.00 → subtotal 92.60
    var1650_id = cotizacion.materiales[0].material_id

    editada = editar_cantidad_material(db, cotizacion.id, var1650_id, MaterialCotizadoCantidadEditar(cantidad=10))

    linea = next(m for m in editada.materiales if m.material_id == var1650_id)
    # cantidad_calculada no se toca: sigue marcando lo que dio la fórmula
    assert (linea.cantidad, linea.cantidad_calculada) == (10, 8)
    assert editada.subtotal == Decimal("107.00")  # 10×7.20 + 35.00
    assert editada.iva_monto == Decimal("16.05")
    assert editada.total == Decimal("123.05")


def test_edita_la_cantidad_de_un_material_agregado_a_mano(db: Session) -> None:
    cotizacion = _cotizacion(db)
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=3))

    editada = editar_cantidad_material(db, cotizacion.id, extra.id, MaterialCotizadoCantidadEditar(cantidad=5))

    linea = next(m for m in editada.materiales if m.material_id == extra.id)
    assert (linea.cantidad, linea.cantidad_calculada) == (5, None)


def test_editar_cantidad_fuera_de_rango_es_422_no_500(db: Session) -> None:
    """Mismo caso que al agregar: sin tope, revienta el UPDATE en vez de rechazarse antes."""
    with pytest.raises(ValidationError):
        MaterialCotizadoCantidadEditar(cantidad=MAXIMO_CANTIDAD_MATERIAL + 1)
    MaterialCotizadoCantidadEditar(cantidad=MAXIMO_CANTIDAD_MATERIAL)


def test_editar_cantidad_de_un_material_que_no_esta_en_la_cotizacion(db: Session) -> None:
    cotizacion = _cotizacion(db)
    otro = _material(db, "NO_PUESTO", Decimal("1.00"))
    with pytest.raises(MaterialNoEstaEnCotizacion):
        editar_cantidad_material(db, cotizacion.id, otro.id, MaterialCotizadoCantidadEditar(cantidad=1))


def test_editar_cantidad_cotizacion_inexistente(db: Session) -> None:
    with pytest.raises(CotizacionNoEncontrada):
        editar_cantidad_material(db, 999_999, 1, MaterialCotizadoCantidadEditar(cantidad=1))


@pytest.mark.parametrize(
    "preparar",
    [
        lambda db, c: setattr(c, "estado", EstadoCotizacion.DESPACHADA),
        lambda db, c: setattr(c, "enviada_at", datetime.now(timezone.utc)),
    ],
    ids=["despachada", "enviada"],
)
def test_no_se_puede_editar_cantidad_de_una_que_ya_avanzo(db: Session, preparar) -> None:
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id
    preparar(db, cotizacion)
    db.commit()
    with pytest.raises(CotizacionNoEditable):
        editar_cantidad_material(db, cotizacion.id, var1650_id, MaterialCotizadoCantidadEditar(cantidad=1))


# Editar precio unitario (revisión con Santi del 15 de diciembre)


def _precio(valor: str) -> MaterialCotizadoPrecioEditar:
    return MaterialCotizadoPrecioEditar(precio_unitario=Decimal(valor))


def test_edita_el_precio_de_una_linea_y_recalcula(db: Session) -> None:
    cotizacion = _cotizacion(db)  # VAR1650: 8 × 7.20; LOG: 35.00
    var1650_id = cotizacion.materiales[0].material_id

    editada = editar_precio_material(db, cotizacion.id, var1650_id, _precio("8.50"))

    linea = next(m for m in editada.materiales if m.material_id == var1650_id)
    assert linea.precio_unitario == Decimal("8.50")
    assert linea.cantidad == 8
    assert editada.subtotal == Decimal("103.00")  # 8×8.50 + 35.00
    assert editada.iva_monto == Decimal("15.45")
    assert editada.total == Decimal("118.45")


def test_editar_precio_no_cambia_el_catalogo(db: Session) -> None:
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id

    editar_precio_material(db, cotizacion.id, var1650_id, _precio("9.99"))

    vigente = db.query(PrecioMaterial).filter_by(material_id=var1650_id, vigente_hasta=None).one()
    assert vigente.precio == Decimal("7.20")


def test_editar_precio_recalcula_el_precio_por_wp(db: Session) -> None:
    cotizacion = _cotizacion(db)
    cotizacion.potencia_kwp = Decimal("1.00")
    db.commit()
    var1650_id = cotizacion.materiales[0].material_id

    editada = editar_precio_material(db, cotizacion.id, var1650_id, _precio("10.00"))

    assert editada.precio_wp == Decimal("0.1150")  # (8×10 + 35) / 1000 Wp


def test_editar_precio_de_un_material_agregado_a_mano(db: Session) -> None:
    cotizacion = _cotizacion(db)
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=2))

    editada = editar_precio_material(db, cotizacion.id, extra.id, _precio("12.25"))

    assert editada.subtotal == Decimal("117.10")  # 57.60 + 35.00 + 2×12.25


def test_el_precio_de_la_logistica_va_en_las_condiciones(db: Session) -> None:
    cotizacion = _cotizacion(db)
    log_id = next(m.material_id for m in cotizacion.materiales if m.material.codigo == "LOG")
    with pytest.raises(PrecioLogisticaEnCondiciones):
        editar_precio_material(db, cotizacion.id, log_id, _precio("50.00"))


@pytest.mark.parametrize("valor", ["0", "-1", "7.255", str(PRECIO_UNITARIO_MAXIMO + 1)])
def test_precio_no_valido_se_rechaza(valor: str) -> None:
    with pytest.raises(ValidationError):
        _precio(valor)


def test_precio_en_el_limite_se_acepta() -> None:
    assert _precio(str(PRECIO_UNITARIO_MAXIMO)).precio_unitario == PRECIO_UNITARIO_MAXIMO
    assert _precio("0.01").precio_unitario == Decimal("0.01")


def test_precio_que_deja_el_total_fuera_de_rango(db: Session) -> None:
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id
    editar_cantidad_material(
        db, cotizacion.id, var1650_id, MaterialCotizadoCantidadEditar(cantidad=MAXIMO_CANTIDAD_MATERIAL)
    )

    with pytest.raises(TotalFueraDeRango):
        editar_precio_material(db, cotizacion.id, var1650_id, _precio(str(PRECIO_UNITARIO_MAXIMO)))

    linea = next(m for m in db.get(Cotizacion, cotizacion.id).materiales if m.material_id == var1650_id)
    assert linea.precio_unitario == Decimal("7.20")


def test_editar_precio_de_un_material_que_no_esta_en_la_cotizacion(db: Session) -> None:
    cotizacion = _cotizacion(db)
    otro = _material(db, "NO_PUESTO", Decimal("1.00"))
    with pytest.raises(MaterialNoEstaEnCotizacion):
        editar_precio_material(db, cotizacion.id, otro.id, _precio("1.00"))


def test_editar_precio_cotizacion_inexistente(db: Session) -> None:
    with pytest.raises(CotizacionNoEncontrada):
        editar_precio_material(db, 999_999, 1, _precio("1.00"))


@pytest.mark.parametrize(
    "preparar",
    [
        lambda db, c: setattr(c, "estado", EstadoCotizacion.DESPACHADA),
        lambda db, c: setattr(c, "enviada_at", datetime.now(timezone.utc)),
    ],
    ids=["despachada", "enviada"],
)
def test_no_se_puede_editar_precio_de_una_que_ya_avanzo(db: Session, preparar) -> None:
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id
    preparar(db, cotizacion)
    db.commit()
    with pytest.raises(CotizacionNoEditable):
        editar_precio_material(db, cotizacion.id, var1650_id, _precio("1.00"))


def test_endpoint_de_precio_traduce_cada_error(api, db: Session) -> None:  # noqa: F811
    h = _cabecera(crear_usuario(db))
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id
    log_id = next(m.material_id for m in cotizacion.materiales if m.material.codigo == "LOG")
    ruta = f"/api/cotizaciones/{cotizacion.id}/materiales"

    r = api.patch(f"{ruta}/{var1650_id}/precio", headers=h, json={"precio_unitario": "8.50"})
    assert r.status_code == 200, r.text
    assert r.json()["total"] == "118.45"
    linea = next(m for m in r.json()["materiales"] if m["material_id"] == var1650_id)
    assert linea["precio_unitario"] == "8.50"

    assert api.patch(f"{ruta}/{var1650_id}/precio", headers=h, json={"precio_unitario": "0"}).status_code == 422
    assert api.patch(f"{ruta}/{var1650_id}/precio", headers=h, json={}).status_code == 422
    assert api.patch(f"{ruta}/{log_id}/precio", headers=h, json={"precio_unitario": "50"}).status_code == 409
    assert api.patch(f"{ruta}/999999/precio", headers=h, json={"precio_unitario": "1"}).status_code == 404
    assert (
        api.patch(f"/api/cotizaciones/999999/materiales/{var1650_id}/precio", headers=h, json={"precio_unitario": "1"})
        .status_code
        == 404
    )
    solo_historial = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.HISTORIAL)))
    assert api.patch(f"{ruta}/{var1650_id}/precio", headers=solo_historial, json={"precio_unitario": "1"}).status_code == 403


# Quitar material


def test_quita_un_material_agregado_a_mano_y_recalcula(db: Session) -> None:
    cotizacion = _cotizacion(db)  # subtotal 92.60
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=3))

    editada = quitar_material(db, cotizacion.id, extra.id)

    assert all(m.material_id != extra.id for m in editada.materiales)
    assert editada.subtotal == Decimal("92.60")
    assert editada.total == Decimal("106.49")  # 92.60 × 1.15


def test_quita_un_material_de_la_formula_y_recalcula(db: Session) -> None:
    """Revisión con Anita del 13 de diciembre: también se quitan los que vienen de la fórmula."""
    cotizacion = _cotizacion(db)  # 8 × 7.20 + 35.00 = 92.60
    var1650_id = cotizacion.materiales[0].material_id
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=3))

    editada = quitar_material(db, cotizacion.id, var1650_id)

    assert all(m.material_id != var1650_id for m in editada.materiales)
    assert editada.subtotal == Decimal("65.00")  # 3 × 10.00 + 35.00
    assert editada.total == Decimal("74.75")


def test_un_material_quitado_de_la_formula_se_puede_volver_a_agregar(db: Session) -> None:
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=3))
    quitar_material(db, cotizacion.id, var1650_id)

    editada = agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=var1650_id, cantidad=5))

    linea = next(m for m in editada.materiales if m.material_id == var1650_id)
    assert (linea.cantidad, linea.cantidad_calculada) == (5, None)


def test_no_se_puede_quitar_el_unico_material(db: Session) -> None:
    cotizacion = _cotizacion(db)
    var1650_id = cotizacion.materiales[0].material_id
    with pytest.raises(MaterialNoEliminable, match="al menos un material"):
        quitar_material(db, cotizacion.id, var1650_id)


def test_no_se_puede_quitar_la_linea_de_logistica(db: Session) -> None:
    """Su monto se corrige en las condiciones; sin la línea, ese campo ya no tendría dónde guardarse."""
    cotizacion = _cotizacion(db)
    log_id = next(m.material_id for m in cotizacion.materiales if m.material.codigo == "LOG")
    with pytest.raises(MaterialNoEliminable, match="logística"):
        quitar_material(db, cotizacion.id, log_id)


def test_quitar_material_que_no_esta_en_la_cotizacion(db: Session) -> None:
    cotizacion = _cotizacion(db)
    otro = _material(db, "NO_PUESTO", Decimal("1.00"))
    with pytest.raises(MaterialNoEstaEnCotizacion):
        quitar_material(db, cotizacion.id, otro.id)


def test_quitar_material_cotizacion_inexistente(db: Session) -> None:
    with pytest.raises(CotizacionNoEncontrada):
        quitar_material(db, 999_999, 1)


@pytest.mark.parametrize(
    "preparar",
    [
        lambda db, c: setattr(c, "estado", EstadoCotizacion.DESPACHADA),
        lambda db, c: setattr(c, "enviada_at", datetime.now(timezone.utc)),
    ],
    ids=["despachada", "enviada"],
)
def test_no_se_puede_quitar_material_de_una_que_ya_avanzo(db: Session, preparar) -> None:
    cotizacion = _cotizacion(db)
    extra = _material(db, "REPUESTO", Decimal("10.00"))
    agregar_material(db, cotizacion.id, MaterialCotizadoAgregar(material_id=extra.id, cantidad=3))
    preparar(db, cotizacion)
    db.commit()
    with pytest.raises(CotizacionNoEditable):
        quitar_material(db, cotizacion.id, extra.id)


# Marcar enviada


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
