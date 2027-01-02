"""Cancelar una cotización: queda en el historial, pero deja de avanzar."""

from datetime import datetime, timezone

import pytest

from app.core.permisos import Permiso
from app.core.security import crear_access_token
from app.models.cotizacion import Cotizacion, EstadoCotizacion
from app.services import correo, tablero
from tests.fabricas import crear_usuario, perfil_personalizado, perfil_produccion
from tests.test_proforma_documentos import settings
from tests.test_validacion import _checklist_ok, _cotizacion, _despachar, _despacho, _items_despacho, _recepcion
from tests.test_validacion import secreto  # noqa: F401
from tests.test_varios_inversores import api, h  # noqa: F401


@pytest.fixture(autouse=True)
def url_publica(monkeypatch):
    monkeypatch.setattr(settings, "BACKEND_URL_PUBLICA", "https://backend.example.com")


@pytest.fixture
def cotizacion(db) -> Cotizacion:
    nueva = _cotizacion(db)
    nueva.created_at = datetime.now(timezone.utc)
    db.commit()
    return nueva


def _cancelar(api, h, cotizacion):  # noqa: F811
    return api.post(f"/api/cotizaciones/{cotizacion.id}/cancelar", headers=h)


def test_cancela_y_conserva_la_etapa(api, db, h, cotizacion):  # noqa: F811
    r = _cancelar(api, h, cotizacion)

    assert r.status_code == 200, r.text
    assert r.json()["cancelada_at"] is not None
    assert r.json()["estado"] == "cotizada"
    db.refresh(cotizacion)
    assert cotizacion.cancelada_por_id is not None


def test_cancelar_dos_veces_no_cambia_la_fecha(api, h, cotizacion):  # noqa: F811
    primera = _cancelar(api, h, cotizacion).json()["cancelada_at"]
    segunda = _cancelar(api, h, cotizacion)
    assert segunda.status_code == 200
    assert segunda.json()["cancelada_at"] == primera


def test_una_instalada_no_se_cancela(api, db, h, cotizacion):  # noqa: F811
    cotizacion.estado = EstadoCotizacion.INSTALADA
    cotizacion.instalada_at = datetime.now(timezone.utc)
    db.commit()

    r = _cancelar(api, h, cotizacion)
    assert r.status_code == 409
    assert "ya está instalada" in r.json()["detail"]


def test_cancelar_exige_permiso_y_que_exista(api, db, h, cotizacion):  # noqa: F811
    for perfil in (perfil_personalizado(db, Permiso.HISTORIAL), perfil_produccion(db)):
        usuario = crear_usuario(db, perfil)
        sin_permiso = {"Authorization": f"Bearer {crear_access_token(usuario_id=usuario.id, version=usuario.version_token)}"}
        assert _cancelar(api, sin_permiso, cotizacion).status_code == 403
    assert api.post("/api/cotizaciones/999999/cancelar", headers=h).status_code == 404


def test_una_cancelada_no_se_corrige_ni_se_envia(api, db, h, cotizacion, monkeypatch):  # noqa: F811
    enviados = []
    monkeypatch.setattr(correo, "enviar_correo", lambda **datos: enviados.append(datos))
    _cancelar(api, h, cotizacion)
    ruta = f"/api/cotizaciones/{cotizacion.id}"

    respuestas = [
        api.patch(f"{ruta}/condiciones", headers=h, json={"plazo_dias": 20}),
        api.post(f"{ruta}/enviada", headers=h),
        api.post(f"{ruta}/enviar-correo", headers=h, json={"destinatario": "cliente@example.com"}),
        api.post(f"{ruta}/enlace-whatsapp", headers=h),
    ]
    for r in respuestas:
        assert r.status_code == 409, r.text
        assert "está cancelada" in r.json()["detail"]
    assert enviados == []
    db.refresh(cotizacion)
    assert cotizacion.enviada_at is None


def test_el_enlace_que_ya_tiene_el_cliente_avisa_que_se_cancelo(api, h, cotizacion):  # noqa: F811
    enlace = api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h).json()["enlace"]
    ruta = enlace.removeprefix("https://backend.example.com")
    assert api.get(ruta).status_code == 200

    _cancelar(api, h, cotizacion)
    r = api.get(ruta)
    assert r.status_code == 410
    assert "Proforma cancelada" in r.text


def test_una_cancelada_no_se_despacha_ni_sale_en_la_lista(api, db, h, cotizacion):  # noqa: F811
    lista = f"/api/validacion/despachos/pendientes?buscar={cotizacion.numero_proforma}"
    assert len(api.get(lista, headers=h).json()) == 1
    items = _items_despacho(db, cotizacion)
    _cancelar(api, h, cotizacion)

    assert api.get(lista, headers=h).json() == []
    r = _despacho(api, h, cotizacion.id, {"destino": "Obra", "items": items, "fotos": []})
    assert r.status_code == 409
    assert "está cancelada" in r.json()["detail"]


def test_despachada_y_cancelada_no_se_recibe_pero_conserva_su_reporte(api, db, h, cotizacion):  # noqa: F811
    _despachar(api, h, db, cotizacion)
    assert _cancelar(api, h, cotizacion).status_code == 200

    db.refresh(cotizacion)
    r = _recepcion(api, h, cotizacion.id, {"recibido_por": "Ana", "items": _checklist_ok(cotizacion)})
    assert r.status_code == 409
    assert "está cancelada" in r.json()["detail"]

    consulta = api.get(f"/api/validacion/cotizaciones/{cotizacion.id}", headers=h).json()
    assert consulta["cancelada_at"] is not None
    assert consulta["despacho"] is not None


def test_el_filtro_de_estado_separa_las_canceladas(api, h, cotizacion):  # noqa: F811
    _cancelar(api, h, cotizacion)

    def ids(consulta: str) -> list[int]:
        return [c["id"] for c in api.get(f"/api/cotizaciones{consulta}", headers=h).json()["resultados"]]

    assert ids("") == [cotizacion.id]
    assert ids("?estado=cancelada") == [cotizacion.id]
    assert ids("?estado=cotizada") == []
    assert api.get("/api/cotizaciones?estado=otra", headers=h).status_code == 422


def test_el_tablero_no_cuenta_las_canceladas(api, db, h, cotizacion):  # noqa: F811
    antes = tablero.obtener_tablero(db)
    assert antes.resumen.total_cotizaciones == 1
    _cancelar(api, h, cotizacion)

    despues = tablero.obtener_tablero(db)
    assert despues.resumen.total_cotizaciones == 0
    assert sum(e.cantidad for e in despues.cotizaciones_por_estado) == 0
    assert sum(p.cantidad for p in despues.cotizaciones_por_periodo) == 0
    assert despues.clientes_frecuentes == []
    assert despues.materiales_mas_consumidos == []


def test_el_proyecto_sale_como_cancelado(api, db, h, cotizacion):  # noqa: F811
    from app.models.cliente import Cliente, TipoIdentificacion
    from app.models.proyecto import Proyecto

    cliente = Cliente(nombre="Cliente Ejemplo", tipo_identificacion=TipoIdentificacion.RUC, identificacion="1710034065001")
    db.add(cliente)
    db.flush()
    proyecto = Proyecto(nombre="Planta", cliente_id=cliente.id, usuario_id=cotizacion.usuario_id)
    db.add(proyecto)
    db.flush()
    cotizacion.proyecto_id = proyecto.id
    db.commit()

    ruta = f"/api/proyectos/{proyecto.id}"
    assert api.get(ruta, headers=h).json()["cancelado"] is False
    _cancelar(api, h, cotizacion)
    assert api.get(ruta, headers=h).json()["cancelado"] is True
    assert api.delete(ruta, headers=h).status_code == 409
