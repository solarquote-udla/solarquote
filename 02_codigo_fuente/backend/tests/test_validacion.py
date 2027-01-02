"""
Validación de materiales: despacho (RF-14), recepción (RF-15) y estado de
la propuesta (RF-16).

Se prueban las reglas del ciclo (cotizada → despachada → recibida →
instalada), la comparación de cantidades, la justificación y las
observaciones obligatorias, los permisos de cada opción del menú, las
fotos y el conteo con IA (ia-service simulado).
"""

import json
import threading
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal

import httpx
import pytest
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.fechas import ZONA_ECUADOR
from app.core.permisos import Permiso
from app.models.cotizacion import Cotizacion, EstadoCotizacion, MaterialCotizado
from app.models.material import Material
from app.models.perfil import Perfil
from app.models.usuario import Usuario
from app.models.validacion import Despacho, ItemRecepcion
from app.services import validacion as servicio
from app.services.tablero import obtener_tablero
from tests.fabricas import crear_usuario, perfil_produccion, perfil_personalizado
from tests.test_varios_inversores import _cabecera, api, h  # noqa: F401

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 100
JPG = b"\xff\xd8\xff\xe0" + b"1" * 100
PDF = b"%PDF-1.7\n" + b"0" * 100

TRAZABILIDAD = {"destino": "Hacienda San José, Cayambe"}


@pytest.fixture(autouse=True)
def secreto(monkeypatch):
    monkeypatch.setattr(settings, "IA_SERVICE_SECRET", "secreto-de-prueba")


def _cotizacion(db: Session, cantidades: dict[str, int] | None = None, numero: str = "CT-901-2026") -> Cotizacion:
    cantidades = cantidades or {"VAR1650": 352, "VAR1350": 374, "CLAMP_F": 120, "LOG": 1}
    materiales = []
    for codigo, cantidad in cantidades.items():
        material = db.scalar(select(Material).where(Material.codigo == codigo))
        if material is None:
            material = Material(codigo=codigo, nombre=f"Material {codigo}", unidad="u")
            db.add(material)
            db.flush()
        materiales.append(MaterialCotizado(material_id=material.id, cantidad=cantidad, precio_unitario=Decimal("1.00")))
    cotizacion = Cotizacion(
        numero_proforma=numero,
        usuario_id=crear_usuario(db, nombre="Santiago Guagalango").id,
        cliente_nombre="Agrícola San José",
        proyecto_nombre="Hacienda San José",
        total=Decimal("100.00"),
        materiales=materiales,
    )
    db.add(cotizacion)
    db.flush()
    return cotizacion


def _ids(db: Session, cotizacion: Cotizacion) -> dict[str, int]:
    return {m.material.codigo: m.material_id for m in cotizacion.materiales}


def _items_despacho(db, cotizacion, cambios: dict[str, int] | None = None) -> list[dict]:
    """Todo lo que sale de planta, con la cantidad cotizada salvo lo que diga `cambios`."""
    cambios = cambios or {}
    return [
        {"material_id": m.material_id, "cantidad_despachada": cambios.get(m.material.codigo, m.cantidad)}
        for m in cotizacion.materiales
        if m.material.codigo != "LOG"
    ]


def _despacho(api, h, cid: int, datos: dict, fotos: list[tuple[str, bytes]] | None = None):
    archivos = [("fotos", (nombre, contenido, "application/octet-stream")) for nombre, contenido in (fotos or [])]
    return api.post(
        f"/api/validacion/cotizaciones/{cid}/despacho",
        headers=h,
        data={"datos": json.dumps(datos)},
        files=archivos or None,
    )


def _guia() -> tuple[str, bytes]:
    """Una foto de guía distinta en cada llamada, para que no salte el aviso de foto repetida."""
    return ("guia.jpg", JPG + uuid.uuid4().bytes)


SIN_GUIA = ("", b"")


def _recepcion(api, h, cid: int, datos: dict, fotos: list[tuple[str, bytes]] | None = None, guia=None):
    guia = guia or _guia()
    archivos = [("fotos", (nombre, contenido, "application/octet-stream")) for nombre, contenido in (fotos or [])]
    if guia is not SIN_GUIA:
        archivos.insert(0, ("guia", (guia[0], guia[1], "application/octet-stream")))
    return api.post(
        f"/api/validacion/cotizaciones/{cid}/recepcion",
        headers=h,
        data={"datos": json.dumps(datos)},
        files=archivos or None,
    )


def _despachar(api, h, db, cotizacion, cambios=None, justificacion=None):
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, cotizacion, cambios), "justificacion": justificacion}
    r = _despacho(api, h, cotizacion.id, datos)
    assert r.status_code == 201, r.text
    return r.json()


def _checklist_ok(cotizacion) -> list[dict]:
    """Llegó todo lo cotizado."""
    return [
        {"material_id": m.material_id, "cantidad_recibida": m.cantidad}
        for m in cotizacion.materiales
        if m.material.codigo != "LOG"
    ]


# RF-14: despacho


def test_despacho_sin_diferencias_pasa_a_despachada(api, db, h):
    c = _cotizacion(db)
    cuerpo = _despachar(api, h, db, c)

    assert cuerpo["estado"] == "despachada"
    [d] = cuerpo["despachos"]
    assert d["numero"] == 1 and d["con_diferencias"] is False and d["justificacion"] is None
    assert d["encargado"] == d["registrado_por"] and d["destino"] == "Hacienda San José, Cayambe"
    assert [i["codigo"] for i in d["items"]] == ["CLAMP_F", "VAR1350", "VAR1650"], "todo menos la logística"
    assert all(i["cantidad_despachada"] == i["cantidad_cotizada"] and i["diferencia"] == 0 for i in d["items"])
    etapas = {e["estado"]: e for e in cuerpo["linea_tiempo"]}
    assert etapas["cotizada"]["alcanzado"] and etapas["cotizada"]["responsable"] == "Santiago Guagalango"
    assert etapas["despachada"]["alcanzado"] and etapas["despachada"]["responsable"] == d["registrado_por"]
    assert not etapas["recibida"]["alcanzado"] and not etapas["instalada"]["alcanzado"]


def test_el_encargado_de_empaque_y_calidad_es_el_usuario_conectado(api, db, h):
    """Plan del 19/12: un solo encargado, el que está conectado, aunque el cliente mande otro nombre."""
    c = _cotizacion(db)
    datos = {**TRAZABILIDAD, "encargado": "Otra persona", "fabricado_por": "Otra", "items": _items_despacho(db, c)}
    [d] = _despacho(api, h, c.id, datos).json()["despachos"]
    assert d["encargado"] == d["registrado_por"] != "Otra persona"
    assert not {"fabricado_por", "soldado_por", "contado_por", "despachado_por"} & set(d)


def _materiales(api, h, c) -> dict[str, dict]:
    return {m["codigo"]: m for m in api.get(f"/api/validacion/cotizaciones/{c.id}", headers=h).json()["materiales"]}


def test_todo_se_despacha_menos_la_logistica_y_la_ia_solo_cuenta_varillas(api, db, h):
    """Santiago (30/12): el despacho lleva todos los materiales, no solo las varillas."""
    c = _cotizacion(db, {"VAR1650": 352, "ANT_VAR": 90, "SOP_A": 40, "CLAMP_F": 120, "LOG": 1})
    materiales = _materiales(api, h, c)
    assert {k for k, m in materiales.items() if not m["se_despacha"]} == {"LOG"}
    assert {k for k, m in materiales.items() if not m["se_recibe"]} == {"LOG"}
    assert {k for k, m in materiales.items() if m["se_cuenta"]} == {"VAR1650", "ANT_VAR"}

    con_log = _items_despacho(db, c) + [{"material_id": _ids(db, c)["LOG"], "cantidad_despachada": 1}]
    assert _despacho(api, h, c.id, {**TRAZABILIDAD, "items": con_log}).status_code == 422

    [d] = _despachar(api, h, db, c)["despachos"]
    assert [i["codigo"] for i in d["items"]] == ["ANT_VAR", "CLAMP_F", "SOP_A", "VAR1650"]


def test_las_varillas_que_cuenta_la_ia_salen_de_la_configuracion(api, db, h, monkeypatch):
    monkeypatch.setattr(settings, "VARILLAS_CODIGOS", "var1650, ")
    materiales = _materiales(api, h, _cotizacion(db))
    assert [codigo for codigo, m in materiales.items() if m["se_cuenta"]] == ["VAR1650"]


def test_una_cotizacion_sin_varillas_tambien_se_despacha(api, db, h):
    assert _despachar(api, h, db, _cotizacion(db, {"SOP_A": 40, "LOG": 1}))["estado"] == "despachada"


def test_solo_logistica_no_tiene_que_despachar(api, db, h):
    c = _cotizacion(db, {"LOG": 1})
    r = _despacho(api, h, c.id, {**TRAZABILIDAD, "items": [{"material_id": _ids(db, c)["LOG"], "cantidad_despachada": 1}]})
    assert r.status_code == 422 and r.json()["detail"] == "La cotización no tiene materiales para despachar."


# Despacho en varias partes


def _faltantes(cuerpo: dict) -> dict[str, int]:
    return {m["codigo"]: m["falta_despachar"] for m in cuerpo["materiales"] if m["falta_despachar"]}


def test_lo_que_no_salio_queda_por_enviar_y_va_en_otro_despacho(api, db, h):
    """Santiago (30/12): si no llegaron los clamps, el sistema avisa cuántos faltan y se envían después."""
    c = _cotizacion(db)
    ids = _ids(db, c)
    cuerpo = _despachar(api, h, db, c, {"CLAMP_F": 0, "VAR1350": 354}, "Los clamps llegan la próxima semana")
    assert cuerpo["estado"] == "despachada"
    assert _faltantes(cuerpo) == {"CLAMP_F": 120, "VAR1350": 20}

    segundo = {
        "destino": "Hacienda San José, Cayambe",
        "numero": 2,
        "items": [
            {"material_id": ids["CLAMP_F"], "cantidad_despachada": 120},
            {"material_id": ids["VAR1350"], "cantidad_despachada": 20},
        ],
    }
    r = _despacho(api, h, c.id, segundo)
    assert r.status_code == 201, r.text
    cuerpo = r.json()
    assert _faltantes(cuerpo) == {}
    assert {m["codigo"]: m["despachada"] for m in cuerpo["materiales"]} == {
        "CLAMP_F": 120, "LOG": 0, "VAR1350": 374, "VAR1650": 352,
    }
    assert [d["numero"] for d in cuerpo["despachos"]] == [1, 2]
    varilla = next(i for i in cuerpo["despachos"][1]["items"] if i["codigo"] == "VAR1350")
    assert (varilla["cantidad_previa"], varilla["cantidad_despachada"], varilla["diferencia"]) == (354, 20, 0)
    assert cuerpo["despachos"][1]["con_diferencias"] is False

    r = _despacho(api, h, c.id, {**segundo, "numero": 3})
    assert r.status_code == 409 and "no queda nada por enviar" in r.json()["detail"]


def test_la_misma_confirmacion_repetida_no_despacha_dos_veces(api, db, h):
    """Si todo salió a medias, los dos pedidos traen los mismos materiales: los separa el número."""
    c = _cotizacion(db, {"VAR1650": 100, "LOG": 1})
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, c, {"VAR1650": 40}), "justificacion": "Un solo atado"}
    assert _despacho(api, h, c.id, datos).status_code == 201
    r = _despacho(api, h, c.id, datos)
    assert r.status_code == 409 and "ya tiene 1 despacho registrado" in r.json()["detail"]
    assert _materiales(api, h, c)["VAR1650"]["despachada"] == 40


def test_el_segundo_despacho_solo_lleva_lo_que_falta(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c, {"CLAMP_F": 0}, "Sin clamps")
    r = _despacho(api, h, c.id, {**TRAZABILIDAD, "numero": 2, "items": _items_despacho(db, c)})
    assert r.status_code == 422 and "sobran 2" in r.json()["detail"]


def test_un_despacho_sin_nada_no_se_registra(api, db, h):
    c = _cotizacion(db)
    datos = {**TRAZABILIDAD, "justificacion": "Nada", "items": _items_despacho(db, c, {"VAR1650": 0, "VAR1350": 0, "CLAMP_F": 0})}
    r = _despacho(api, h, c.id, datos)
    assert r.status_code == 422 and r.json()["detail"] == "Escribe cuánto se envía de al menos un material."


def test_la_lista_dice_a_cual_le_falta_material_por_enviar(api, db, h):
    _cotizacion(db, numero="CT-941-2026")
    _despachar(api, h, db, _cotizacion(db, numero="CT-942-2026"))
    _despachar(api, h, db, _cotizacion(db, numero="CT-943-2026"), {"CLAMP_F": 0}, "Sin clamps")
    filas = api.get("/api/validacion/despachos/pendientes", headers=h, params={"buscar": "CT-94"}).json()
    assert {f["numero_proforma"]: f["falta_despachar"] for f in filas} == {
        "CT-941-2026": False, "CT-942-2026": False, "CT-943-2026": True,
    }


def test_destino_por_defecto_es_la_direccion_del_proyecto(api, db, h):
    from app.models.cliente import Cliente, TipoIdentificacion
    from app.models.proyecto import Proyecto

    cliente = Cliente(
        nombre="Agrícola San José",
        tipo_identificacion=TipoIdentificacion.RUC,
        identificacion="1710034065001",
        direccion="Av. Natalia Jarrín, Cayambe",
    )
    db.add(cliente)
    db.flush()
    proyecto = Proyecto(
        nombre="Hacienda", cliente_id=cliente.id, usuario_id=crear_usuario(db).id, ubicacion="Vía a Olmedo km 3, Cayambe"
    )
    db.add(proyecto)
    db.flush()
    c = _cotizacion(db)
    c.proyecto_id = proyecto.id
    db.flush()
    sin_destino = {k: v for k, v in TRAZABILIDAD.items() if k != "destino"}

    assert api.get(f"/api/validacion/cotizaciones/{c.id}", headers=h).json()["destino_sugerido"] == "Vía a Olmedo km 3, Cayambe"
    [d] = _despacho(api, h, c.id, {**sin_destino, "items": _items_despacho(db, c)}).json()["despachos"]
    assert d["destino"] == "Vía a Olmedo km 3, Cayambe"

    otra = _cotizacion(db, numero="CT-903-2026")
    proyecto_sin_direccion = Proyecto(nombre="Sin dirección", cliente_id=cliente.id, usuario_id=proyecto.usuario_id)
    db.add(proyecto_sin_direccion)
    db.flush()
    otra.proyecto_id = proyecto_sin_direccion.id
    db.flush()
    db.expire(otra)
    assert api.get(f"/api/validacion/cotizaciones/{otra.id}", headers=h).json()["destino_sugerido"] == "Av. Natalia Jarrín, Cayambe"


def test_diferencia_en_el_despacho_exige_justificacion(api, db, h):
    c = _cotizacion(db)
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, c, {"VAR1650": 350})}

    r = _despacho(api, h, c.id, datos)
    assert r.status_code == 422 and "justificación" in r.json()["detail"]
    assert db.get(Cotizacion, c.id).estado == EstadoCotizacion.COTIZADA

    r = _despacho(api, h, c.id, {**datos, "justificacion": "   "})
    assert r.status_code == 422, "una justificación en blanco no cuenta"

    cuerpo = _despachar(api, h, db, c, {"VAR1650": 350}, "Dos varillas con fallas de soldadura")
    [d] = cuerpo["despachos"]
    var = next(i for i in d["items"] if i["codigo"] == "VAR1650")
    assert var["diferencia"] == -2 and d["con_diferencias"] is True


@pytest.mark.parametrize(
    "items_fn, motivo",
    [
        (lambda its: its[:-1], "falta un material"),
        (lambda its: its + its[:1], "material repetido"),
        (lambda its: its + [{"material_id": 999_999, "cantidad_despachada": 1}], "material ajeno"),
    ],
)
def test_el_despacho_debe_cubrir_exactamente_los_materiales_cotizados(api, db, h, items_fn, motivo):
    c = _cotizacion(db)
    r = _despacho(api, h, c.id, {**TRAZABILIDAD, "items": items_fn(_items_despacho(db, c))})
    assert r.status_code == 422, motivo


def test_mensaje_de_materiales_del_despacho_sin_error_de_contraccion(api, db, h):
    """"de el despacho" debe contraerse a "del despacho" (la recepción no contrae)."""
    c = _cotizacion(db)
    r = _despacho(api, h, c.id, {**TRAZABILIDAD, "items": _items_despacho(db, c)[:-1]})
    assert "del despacho" in r.json()["detail"]
    assert "de el despacho" not in r.json()["detail"]


def test_destino_y_cantidades_no_negativas(api, db, h):
    c = _cotizacion(db)
    items = _items_despacho(db, c)
    sin_destino = {k: v for k, v in TRAZABILIDAD.items() if k != "destino"}
    r = _despacho(api, h, c.id, {**sin_destino, "items": items})
    assert r.status_code == 422 and "no tiene dirección" in r.json()["detail"], "sin proyecto no hay dirección que sugerir"
    items[0]["cantidad_despachada"] = -1
    assert _despacho(api, h, c.id, {**TRAZABILIDAD, "items": items}).status_code == 422
    assert _despacho(api, h, c.id, {**TRAZABILIDAD, "items": []}).status_code == 422
    r = api.post(f"/api/validacion/cotizaciones/{c.id}/despacho", headers=h, data={"datos": "{no es json"})
    assert r.status_code == 422


def test_no_se_despacha_dos_veces(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    r = _despacho(api, h, c.id, {**TRAZABILIDAD, "items": _items_despacho(db, c)})
    assert r.status_code == 409 and "Ya se despachó todo lo cotizado" in r.json()["detail"]
    assert db.scalar(select(Despacho).where(Despacho.cotizacion_id == c.id)) is not None


def test_despacho_de_cotizacion_inexistente(api, h):
    r = _despacho(api, h, 999_999, {**TRAZABILIDAD, "items": [{"material_id": 1, "cantidad_despachada": 1}]})
    assert r.status_code == 404


# Fotos del lote


def test_fotos_del_despacho_se_guardan_y_se_pueden_ver(api, db, h):
    c = _cotizacion(db)
    ids = _ids(db, c)
    datos = {
        **TRAZABILIDAD,
        "items": [
            {**i, "conteo_ia": 352 if i["material_id"] == ids["VAR1650"] else None} for i in _items_despacho(db, c)
        ],
        "fotos": [{"material_id": ids["VAR1650"], "conteo_ia": 200}, {"material_id": ids["VAR1650"], "conteo_ia": 152}],
    }
    r = _despacho(api, h, c.id, datos, [("lote-1.png", PNG), ("lote-2.jpg", JPG)])
    assert r.status_code == 201, r.text
    [d] = r.json()["despachos"]
    fotos = d["fotos"]
    assert [(f["nombre_archivo"], f["conteo_ia"]) for f in fotos] == [("lote-1.png", 200), ("lote-2.jpg", 152)]
    var = next(i for i in d["items"] if i["codigo"] == "VAR1650")
    assert var["conteo_ia"] == 352

    foto = api.get(f"/api/validacion/cotizaciones/{c.id}/fotos/{fotos[1]['id']}", headers=h)
    assert foto.status_code == 200 and foto.headers["content-type"] == "image/jpeg" and foto.content == JPG

    otra = _cotizacion(db, numero="CT-902-2026")
    assert api.get(f"/api/validacion/cotizaciones/{otra.id}/fotos/{fotos[1]['id']}", headers=h).status_code == 404


def test_fotos_invalidas_se_rechazan_sin_despachar(api, db, h):
    c = _cotizacion(db)
    ids = _ids(db, c)
    base = {**TRAZABILIDAD, "items": _items_despacho(db, c)}
    una = {**base, "fotos": [{"material_id": ids["VAR1650"]}]}

    assert _despacho(api, h, c.id, una, [("lote.pdf", PDF)]).status_code == 415
    assert _despacho(api, h, c.id, una, [("vacia.png", b"")]).status_code == 422
    assert _despacho(api, h, c.id, base, [("sin-datos.png", PNG)]).status_code == 422, "foto sin su material"
    ajena = {**base, "fotos": [{"material_id": 999_999}]}
    assert _despacho(api, h, c.id, ajena, [("lote.png", PNG)]).status_code == 422
    assert db.get(Cotizacion, c.id).estado == EstadoCotizacion.COTIZADA


def test_la_misma_foto_dos_veces_en_un_despacho(api, db, h):
    c = _cotizacion(db)
    ids = _ids(db, c)
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, c), "fotos": [{"material_id": ids["VAR1650"]}] * 2}
    r = _despacho(api, h, c.id, datos, [("a.png", PNG), ("b.png", PNG)])
    assert r.status_code == 422 and r.json()["detail"] == "Subiste la misma foto dos veces (a.png y b.png)."
    assert db.get(Cotizacion, c.id).estado == EstadoCotizacion.COTIZADA


def test_foto_ya_usada_en_otro_despacho(api, db, h, monkeypatch):
    """Anita (16/12): una foto vieja no prueba nada del lote de hoy."""
    primera = _cotizacion(db, numero="CT-921-2026")
    ids = _ids(db, primera)
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, primera), "fotos": [{"material_id": ids["VAR1650"]}]}
    assert _despacho(api, h, primera.id, datos, [("lote.jpg", JPG)]).status_code == 201

    segunda = _cotizacion(db, numero="CT-922-2026")
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, segunda), "fotos": [{"material_id": ids["VAR1650"]}]}
    r = _despacho(api, h, segunda.id, datos, [("otra.jpg", JPG)])
    assert r.status_code == 422
    assert r.json()["detail"].startswith("otra.jpg: Esta foto ya se subió en el despacho de CT-921-2026 el ")
    assert r.json()["detail"].endswith(". Toma una foto nueva.")

    # El conteo con IA avisa antes, sin bloquear
    monkeypatch.setattr(
        "app.services.ia_service.httpx.post",
        lambda *a, **k: httpx.Response(200, json={"cantidad": 1, "confianza": 0.5, "advertencias": []}),
    )
    conteo = api.post(f"/api/validacion/cotizaciones/{segunda.id}/conteo", headers=h, files={"foto": ("otra.jpg", JPG)})
    assert "ya se subió en el despacho de CT-921-2026" in conteo.json()["foto_repetida"]


def test_foto_de_recepcion_ya_usada(api, db, h):
    c = _cotizacion(db)
    ids = _ids(db, c)
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, c), "fotos": [{"material_id": ids["VAR1650"]}]}
    assert _despacho(api, h, c.id, datos, [("lote.png", PNG)]).status_code == 201
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)}, [("llegada.png", PNG)])
    assert r.status_code == 422 and "ya se subió en el despacho" in r.json()["detail"]


def test_foto_de_mas_de_10_mb(api, db, h):
    c = _cotizacion(db)
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, c), "fotos": [{"material_id": _ids(db, c)["LOG"]}]}
    grande = PNG + b"0" * servicio.TAMANO_MAXIMO_FOTO
    assert _despacho(api, h, c.id, datos, [("grande.png", grande)]).status_code == 413


# Conteo con IA


def test_conteo_de_varillas_reenvia_la_foto_a_ia_service(api, db, h, monkeypatch):
    c = _cotizacion(db)
    enviado = {}

    def falso_post(url, files, headers, timeout):
        enviado.update(url=url, secreto=headers["X-Internal-Secret"], contenido=files["archivo"][1])
        return httpx.Response(200, json={"cantidad": 348, "confianza": 0.8, "advertencias": ["Borde izquierdo con sombra."]})

    monkeypatch.setattr("app.services.ia_service.httpx.post", falso_post)
    r = api.post(f"/api/validacion/cotizaciones/{c.id}/conteo", headers=h, files={"foto": ("lote.jpg", JPG, "image/jpeg")})
    assert r.status_code == 200, r.text
    assert r.json() == {
        "cantidad": 348,
        "confianza": 0.8,
        "advertencias": ["Borde izquierdo con sombra."],
        "foto_repetida": None,
    }
    assert enviado["url"].endswith("/api/varillas/contar") and enviado["secreto"] == "secreto-de-prueba"
    assert enviado["contenido"] == JPG
    assert db.get(Cotizacion, c.id).estado == EstadoCotizacion.COTIZADA, "contar no despacha"


def test_conteo_errores(api, db, h, monkeypatch):
    c = _cotizacion(db)
    ruta = f"/api/validacion/cotizaciones/{c.id}/conteo"
    assert api.post(ruta, headers=h, files={"foto": ("lote.pdf", PDF)}).status_code == 415

    monkeypatch.setattr("app.services.ia_service.httpx.post", lambda *a, **k: httpx.Response(503, json={"detail": "Falta la clave de Anthropic."}))
    r = api.post(ruta, headers=h, files={"foto": ("lote.png", PNG)})
    assert r.status_code == 503 and r.json()["detail"] == "Falta la clave de Anthropic."

    def caido(*a, **k):
        raise httpx.ConnectError("sin red")

    monkeypatch.setattr("app.services.ia_service.httpx.post", caido)
    assert api.post(ruta, headers=h, files={"foto": ("lote.png", PNG)}).status_code == 502

    monkeypatch.setattr(settings, "IA_SERVICE_SECRET", None)
    assert api.post(ruta, headers=h, files={"foto": ("lote.png", PNG)}).status_code == 503

    _despachar(api, h, db, c)
    assert api.post(ruta, headers=h, files={"foto": ("lote.png", PNG)}).status_code == 409


# RF-15: recepción


def test_recepcion_antes_del_despacho(api, db, h):
    c = _cotizacion(db)
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)})
    assert r.status_code == 409 and "cotizada" in r.json()["detail"]


def _recibir(api, h, c, cantidades: dict[str, int | None], numero=1, observaciones=None):
    """Registra lo que llegó de cada material, con su observación si la hay."""
    ids = {m.material.codigo: m.material_id for m in c.materiales}
    notas = observaciones or {}
    items = [
        {"material_id": ids[codigo], "cantidad_recibida": cantidad, "observacion": notas.get(codigo)}
        for codigo, cantidad in cantidades.items()
    ]
    return _recepcion(api, h, c.id, {"numero": numero, "recibido_por": "Ing. Pérez", "items": items})


def test_el_sistema_pone_ok_solo_si_llego_todo_lo_cotizado(api, db, h):
    """Santiago (30/12): que Producción no pueda poner OK si en el despacho no se envió completo."""
    c = _cotizacion(db)
    _despachar(api, h, db, c, {"VAR1650": 350}, "Dos varillas con fallas")
    r = _recibir(
        api, h, c, {"VAR1650": 350, "VAR1350": 374, "CLAMP_F": 100}, observaciones={"CLAMP_F": "Una caja no llegó"}
    )
    assert r.status_code == 201, r.text
    cuerpo = r.json()
    [rec] = cuerpo["recepciones"]
    estados = {i["codigo"]: (i["cantidad_esperada"], i["cantidad_recibida"], i["estado"]) for i in rec["items"]}
    # De VAR1650 llegó todo lo que salió, pero todavía faltan 2 por despachar
    assert estados == {"VAR1650": (350, 350, "pendiente"), "VAR1350": (374, 374, "ok"), "CLAMP_F": (120, 100, "pendiente")}
    assert "LOG" not in estados, "la logística no se revisa en la recepción"
    resumen = {
        m["codigo"]: (m["falta_despachar"], m["por_recibir"], m["completo"])
        for m in cuerpo["materiales"] if m["se_recibe"]
    }
    assert resumen == {"VAR1650": (2, 0, False), "VAR1350": (0, 0, True), "CLAMP_F": (0, 20, False)}
    assert cuerpo["estado"] == "despachada", "con materiales pendientes la propuesta no se cierra"
    assert not next(e for e in cuerpo["linea_tiempo"] if e["estado"] == "recibida")["alcanzado"]


def test_lo_pendiente_se_completa_con_otro_despacho_y_otra_recepcion(api, db, h):
    c = _cotizacion(db)
    ids = _ids(db, c)
    _despachar(api, h, db, c, {"CLAMP_F": 0}, "Los clamps llegan después")
    assert _recibir(api, h, c, {"VAR1650": 352, "VAR1350": 374}).json()["estado"] == "despachada"

    r = _recibir(api, h, c, {"CLAMP_F": 120}, numero=2)
    assert r.status_code == 409 and "Falta registrar otro despacho" in r.json()["detail"]

    clamps = {"destino": "Cayambe", "numero": 2, "items": [{"material_id": ids["CLAMP_F"], "cantidad_despachada": 120}]}
    assert _despacho(api, h, c.id, clamps).status_code == 201
    r = _recibir(api, h, c, {"CLAMP_F": 120}, numero=2)
    assert r.status_code == 201, r.text
    cuerpo = r.json()
    assert cuerpo["estado"] == "recibida"
    assert [x["numero"] for x in cuerpo["recepciones"]] == [1, 2]
    assert all(x["guia"] for x in cuerpo["recepciones"]), "cada entrega trae su guía firmada"
    recibida = next(e for e in cuerpo["linea_tiempo"] if e["estado"] == "recibida")
    assert recibida["fecha"] == cuerpo["recepciones"][1]["created_at"] and recibida["responsable"] == "Ing. Pérez"


def test_lo_que_no_llego_se_registra_cuando_llega(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    todo = {"VAR1650": 344, "VAR1350": 374, "CLAMP_F": None}
    assert _recibir(api, h, c, todo, observaciones={"VAR1650": "8 dobladas"}).json()["estado"] == "despachada"
    cuerpo = _recibir(api, h, c, {"VAR1650": 8, "CLAMP_F": 120}, numero=2).json()
    assert cuerpo["estado"] == "recibida"
    assert {i["codigo"]: i["cantidad_esperada"] for i in cuerpo["recepciones"][1]["items"]} == {"VAR1650": 8, "CLAMP_F": 120}


def test_lo_enviado_de_mas_tambien_tiene_que_llegar(api, db, h):
    c = _cotizacion(db, {"VAR1650": 868, "LOG": 1})
    _despachar(api, h, db, c, {"VAR1650": 870}, "Se redondea al atado")
    r = _recibir(api, h, c, {"VAR1650": 868}, observaciones={"VAR1650": "Faltan 2"})
    assert r.json()["estado"] == "despachada" and not r.json()["materiales"][1]["completo"]
    assert _recibir(api, h, c, {"VAR1650": 2}, numero=2).json()["estado"] == "recibida"


def test_la_recepcion_exige_la_guia_de_remision(api, db, h):
    """CC-17: la guía firmada por el comprador reemplaza la firma en el celular."""
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)}, guia=SIN_GUIA)
    assert r.status_code == 422 and r.json()["detail"] == "Sube la foto de la guía de remisión firmada."
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)}, guia=("guia.pdf", PDF))
    assert r.status_code == 415
    assert db.get(Cotizacion, c.id).estado == EstadoCotizacion.DESPACHADA


def test_la_guia_va_aparte_de_las_fotos_y_se_puede_ver(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    guia = ("guia-firmada.jpg", JPG + b"guia-unica")
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)}, [("descarga.png", PNG)], guia)
    assert r.status_code == 201, r.text
    [rec] = r.json()["recepciones"]
    assert rec["guia"]["nombre_archivo"] == "guia-firmada.jpg"
    assert [f["nombre_archivo"] for f in rec["fotos"]] == ["descarga.png"]
    foto = api.get(f"/api/validacion/cotizaciones/{c.id}/fotos/{rec['guia']['id']}", headers=h)
    assert foto.status_code == 200 and foto.content == guia[1]

    otra = _cotizacion(db, numero="CT-904-2026")
    _despachar(api, h, db, otra)
    r = _recepcion(api, h, otra.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(otra)}, guia=guia)
    assert r.status_code == 422 and "ya se subió en la recepción de CT-901-2026" in r.json()["detail"]


def test_la_misma_foto_como_guia_y_como_evidencia(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    guia = _guia()
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)}, [guia], guia)
    assert r.status_code == 422 and "misma foto dos veces" in r.json()["detail"]


def test_la_recepcion_no_lleva_la_logistica(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    con_log = _checklist_ok(c) + [{"material_id": _ids(db, c)["LOG"], "cantidad_recibida": 1}]
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": con_log})
    assert r.status_code == 422 and "sobran 1" in r.json()["detail"]


@pytest.mark.parametrize(
    "item, mensaje",
    [
        ({"cantidad_recibida": 300}, "llegaron menos de las despachadas"),
        ({"cantidad_recibida": 300, "observacion": "  "}, "llegaron menos de las despachadas"),
        ({"cantidad_recibida": 360, "observacion": "sobran"}, "solo había 352 por recibir"),
    ],
)
def test_recepcion_incoherente_se_rechaza(api, db, h, item, mensaje):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    items = [{**i, **item} if i["material_id"] == _ids(db, c)["VAR1650"] else i for i in _checklist_ok(c)]
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": items})
    assert r.status_code == 422 and mensaje in r.json()["detail"]
    assert db.get(Cotizacion, c.id).estado == EstadoCotizacion.DESPACHADA


def test_el_estado_que_mande_la_pantalla_no_cuenta(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c, {"CLAMP_F": 100}, "Falta una caja")
    items = [{"material_id": m, "cantidad_recibida": n, "estado": "ok"} for m, n in
             ((_ids(db, c)["VAR1650"], 352), (_ids(db, c)["VAR1350"], 374), (_ids(db, c)["CLAMP_F"], 100))]
    cuerpo = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": items}).json()
    assert {i["codigo"]: i["estado"] for i in cuerpo["recepciones"][0]["items"]}["CLAMP_F"] == "pendiente"


def test_una_recepcion_sin_nada_no_se_registra(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    r = _recibir(api, h, c, {"VAR1650": None, "VAR1350": None, "CLAMP_F": None})
    assert r.status_code == 422 and r.json()["detail"] == "Escribe cuánto llegó de al menos un material."


def test_la_misma_recepcion_repetida_no_se_guarda_dos_veces(api, db, h):
    c = _cotizacion(db, {"VAR1650": 100, "LOG": 1})
    _despachar(api, h, db, c)
    parte = {"VAR1650": 40}
    assert _recibir(api, h, c, parte, observaciones={"VAR1650": "Llegó un atado"}).status_code == 201
    r = _recibir(api, h, c, parte, observaciones={"VAR1650": "Llegó un atado"})
    assert r.status_code == 409 and "ya tiene 1 recepción registrada" in r.json()["detail"]


def test_la_recepcion_confirmada_no_se_modifica(api, db, h):
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    datos = {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)}
    assert _recepcion(api, h, c.id, datos).status_code == 201
    assert _recepcion(api, h, c.id, datos).status_code == 409


def test_la_base_rechaza_un_item_de_recepcion_incoherente(api, db, h):
    """El CHECK protege aunque alguien escriba sin pasar por la API."""
    c = _cotizacion(db)
    _despachar(api, h, db, c)
    _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)})
    item = db.scalar(select(ItemRecepcion).limit(1))
    item.estado, item.observacion = "diferencia", None
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


# RF-16: instalación y línea de tiempo


def test_ciclo_completo_hasta_instalada(api, db, h):
    c = _cotizacion(db)
    ruta = f"/api/validacion/cotizaciones/{c.id}/instalacion"
    assert api.post(ruta, headers=h).status_code == 409, "no se instala lo que no se recibió"

    _despachar(api, h, db, c)
    assert api.post(ruta, headers=h).status_code == 409
    _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)})

    r = api.post(ruta, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "instalada"
    etapas = r.json()["linea_tiempo"]
    assert [e["estado"] for e in etapas] == ["cotizada", "despachada", "recibida", "instalada"]
    assert all(e["alcanzado"] and e["fecha"] for e in etapas)
    fechas = [datetime.fromisoformat(e["fecha"]) for e in etapas]
    assert fechas == sorted(fechas)
    assert api.post(ruta, headers=h).status_code == 409, "no se instala dos veces"


def test_la_base_exige_fecha_de_instalacion_coherente(db):
    c = _cotizacion(db)
    c.estado = EstadoCotizacion.INSTALADA
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_consultar_seguimiento(api, db, h):
    c = _cotizacion(db)
    r = api.get(f"/api/validacion/cotizaciones/{c.id}", headers=h)
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["numero_proforma"] == "CT-901-2026" and cuerpo["despachos"] == [] and cuerpo["recepciones"] == []
    assert [(m["codigo"], m["cantidad"]) for m in cuerpo["materiales"]] == [("CLAMP_F", 120), ("LOG", 1), ("VAR1350", 374), ("VAR1650", 352)]
    assert api.get("/api/validacion/cotizaciones/999999", headers=h).status_code == 404


# Listas


def test_listas_de_despacho_y_recepcion(api, db, h):
    por_despachar = _cotizacion(db, numero="CT-911-2026")
    despachada = _cotizacion(db, numero="CT-912-2026")
    recibida = _cotizacion(db, numero="CT-913-2026")
    instalada = _cotizacion(db, numero="CT-914-2026")
    for c in (despachada, recibida, instalada):
        _despachar(api, h, db, c)
    for c in (recibida, instalada):
        _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)})
    api.post(f"/api/validacion/cotizaciones/{instalada.id}/instalacion", headers=h)

    # Sin buscar ni elegir fechas, el despacho no lista nada (Anita, 16/12)
    assert api.get("/api/validacion/despachos/pendientes", headers=h).json() == []
    hoy = datetime.now(timezone.utc).astimezone(ZONA_ECUADOR).date().isoformat()
    despacho = {
        f["numero_proforma"]: f
        for f in api.get("/api/validacion/despachos/pendientes", headers=h, params={"desde": hoy, "hasta": hoy}).json()
    }
    assert {"CT-911-2026", "CT-912-2026"} <= set(despacho) and not {"CT-913-2026", "CT-914-2026"} & set(despacho)
    assert despacho["CT-911-2026"]["fecha_despacho"] is None and despacho["CT-912-2026"]["fecha_despacho"]

    recepcion = {f["numero_proforma"] for f in api.get("/api/validacion/recepciones/pendientes", headers=h).json()}
    assert {"CT-912-2026", "CT-913-2026"} <= recepcion and not {"CT-911-2026", "CT-914-2026"} & recepcion

    buscados = api.get("/api/validacion/despachos/pendientes", headers=h, params={"buscar": "ct-911"}).json()
    assert [f["numero_proforma"] for f in buscados] == ["CT-911-2026"]
    assert api.get("/api/validacion/despachos/pendientes", headers=h, params={"buscar": "100%_"}).json() == []
    assert por_despachar.id in {f["cotizacion_id"] for f in despacho.values()}


def test_despacho_filtra_por_fechas_de_emision(api, db, h):
    vieja = _cotizacion(db, numero="CT-931-2026")
    vieja.created_at = datetime(2026, 11, 3, 15, tzinfo=timezone.utc)
    nueva = _cotizacion(db, numero="CT-932-2026")
    nueva.created_at = datetime(2026, 12, 10, 4, 30, tzinfo=timezone.utc)  # 9/12 en Ecuador
    db.flush()

    def numeros(**params):
        r = api.get("/api/validacion/despachos/pendientes", headers=h, params=params)
        assert r.status_code == 200, r.text
        return {f["numero_proforma"] for f in r.json()} & {"CT-931-2026", "CT-932-2026"}

    assert numeros(desde="2026-11-01", hasta="2026-11-30") == {"CT-931-2026"}
    assert numeros(desde="2026-12-09", hasta="2026-12-09") == {"CT-932-2026"}
    assert numeros(desde="2026-12-10") == set()
    assert numeros(hasta="2026-12-31") == {"CT-931-2026", "CT-932-2026"}
    r = api.get("/api/validacion/despachos/pendientes", headers=h, params={"desde": "2026-12-10", "hasta": "2026-12-01"})
    assert r.status_code == 422


# Permisos


def test_permisos_de_cada_opcion(api, db, h):
    c = _cotizacion(db)
    produccion = _cabecera(crear_usuario(db, perfil=perfil_produccion(db)))
    solo_recepcion = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.RECEPCION)))
    solo_historial = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.HISTORIAL)))
    solo_clientes = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.CLIENTES)))
    datos = {**TRAZABILIDAD, "items": _items_despacho(db, c)}

    # El Personal de Producción despacha y recibe por defecto
    assert api.get("/api/validacion/despachos/pendientes", headers=produccion).status_code == 200
    assert api.get("/api/validacion/recepciones/pendientes", headers=produccion).status_code == 200

    assert _despacho(api, solo_recepcion, c.id, datos).status_code == 403
    assert _despacho(api, solo_historial, c.id, datos).status_code == 403
    assert api.get("/api/validacion/despachos/pendientes", headers=solo_historial).status_code == 403
    assert api.post(f"/api/validacion/cotizaciones/{c.id}/conteo", headers=solo_recepcion, files={"foto": ("a.png", PNG)}).status_code == 403
    assert _despacho(api, produccion, c.id, datos).status_code == 201

    assert _recepcion(api, solo_historial, c.id, {"recibido_por": "X", "items": _checklist_ok(c)}).status_code == 403
    assert _recepcion(api, solo_recepcion, c.id, {"recibido_por": "X", "items": _checklist_ok(c)}).status_code == 201

    # El seguimiento y la instalación también los usa quien consulta el historial
    assert api.get(f"/api/validacion/cotizaciones/{c.id}", headers=solo_historial).status_code == 200
    assert api.get(f"/api/validacion/cotizaciones/{c.id}", headers=solo_clientes).status_code == 403
    assert api.post(f"/api/validacion/cotizaciones/{c.id}/instalacion", headers=solo_clientes).status_code == 403
    assert api.post(f"/api/validacion/cotizaciones/{c.id}/instalacion", headers=solo_historial).status_code == 200


# Tablero (RF-13)


def test_tablero_cuenta_lotes_despachados_y_recibidos(api, db, h):
    antes = obtener_tablero(db).resumen
    a, b = _cotizacion(db, numero="CT-921-2026"), _cotizacion(db, numero="CT-922-2026")
    _despachar(api, h, db, a)
    _despachar(api, h, db, b)
    _recepcion(api, h, b.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(b)})
    despues = obtener_tablero(db).resumen
    assert despues.lotes_despachados - antes.lotes_despachados == 2
    assert despues.lotes_recibidos - antes.lotes_recibidos == 1


# Concurrencia


def test_dos_despachos_simultaneos_solo_uno_gana(_engine):
    """
    La segunda confirmación espera el bloqueo de la fila y, al obtenerlo,
    encuentra la propuesta ya despachada: 409, no un segundo despacho.
    """
    with Session(_engine) as preparar:
        c = _cotizacion(preparar, numero=f"CT-99{int(time.time()) % 10}-2026")
        usuario = crear_usuario(preparar)
        preparar.commit()
        ids = {"cotizacion": c.id, "usuario": usuario.id, "perfil": usuario.perfil_id,
               "creador": c.usuario_id, "materiales": [m.material_id for m in c.materiales]}
        cantidades = {m.material_id: m.cantidad for m in c.materiales if m.material.codigo != "LOG"}

    from app.schemas.validacion import DespachoCrear

    datos = DespachoCrear(
        **TRAZABILIDAD,
        items=[{"material_id": mid, "cantidad_despachada": cant} for mid, cant in cantidades.items()],
    )
    primera, segunda = Session(_engine), Session(_engine)
    resultado = {}
    try:
        servicio._bloquear(primera, ids["cotizacion"], servicio.ESTADOS_POR_DESPACHAR, "despachar")

        def segundo_despacho():
            try:
                servicio.registrar_despacho(segunda, ids["cotizacion"], datos, [], segunda.get(Usuario, ids["usuario"]))
                resultado["segunda"] = "despachó"
            except servicio.EstadoNoPermitido:
                resultado["segunda"] = "409"

        hilo = threading.Thread(target=segundo_despacho)
        hilo.start()
        time.sleep(0.5)
        assert hilo.is_alive(), "la segunda confirmación debía esperar el bloqueo"
        servicio.registrar_despacho(primera, ids["cotizacion"], datos, [], primera.get(Usuario, ids["usuario"]))
        hilo.join(timeout=10)
        assert resultado == {"segunda": "409"}
    finally:
        primera.close()
        if "hilo" in locals():
            hilo.join(timeout=10)
        segunda.close()
        with Session(_engine) as limpiar:
            # Por el ORM: borra en cascada los materiales cotizados y el despacho
            limpiar.delete(limpiar.get(Cotizacion, ids["cotizacion"]))
            limpiar.flush()
            limpiar.execute(delete(Usuario).where(Usuario.id.in_([ids["usuario"], ids["creador"]])))
            limpiar.execute(delete(Material).where(Material.id.in_(ids["materiales"])))
            if limpiar.scalar(select(Usuario.id).where(Usuario.perfil_id == ids["perfil"]).limit(1)) is None:
                limpiar.execute(delete(Perfil).where(Perfil.id == ids["perfil"]))
            limpiar.commit()
