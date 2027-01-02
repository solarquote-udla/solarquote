"""Reporte de recepción en PDF (RF-15), con la guía de remisión firmada (CC-17)."""

import io
import re
import uuid
import zlib

from PIL import Image
from sqlalchemy.orm import Session

from app.services import reporte_recepcion
from app.services import validacion as servicio
from tests.test_validacion import (  # noqa: F401
    TRAZABILIDAD,
    _checklist_ok,
    _cotizacion,
    _despacho,
    _ids,
    _items_despacho,
    _recepcion,
    secreto,
)
from tests.test_varios_inversores import api, h  # noqa: F401


def _imagen(formato: str, color, tamano=(400, 300)) -> bytes:
    salida = io.BytesIO()
    Image.new("RGB", tamano, color).save(salida, format=formato)
    return salida.getvalue()


def _guia() -> tuple[str, bytes]:
    """Una imagen de verdad y distinta en cada llamada (el control de fotos repetidas mira los bytes)."""
    r, g, b = uuid.uuid4().bytes[:3]
    return ("guia-firmada.jpg", _imagen("JPEG", (r, g, b), (600, 800)))


def _recibida(api, db, h, fotos=None, items=None, observaciones=None, guia=None):
    c = _cotizacion(db)
    assert _despacho(api, h, c.id, {**TRAZABILIDAD, "items": _items_despacho(db, c)}).status_code == 201
    datos = {"recibido_por": "Ing. Pérez", "items": items or _checklist_ok(c), "observaciones": observaciones}
    r = _recepcion(api, h, c.id, datos, fotos, guia or _guia())
    assert r.status_code == 201, r.text
    return c


def _texto_pdf(contenido: bytes) -> str:
    """Texto de las páginas sin comprimir, suficiente para buscar frases cortas."""
    texto = []
    for flujo in re.findall(rb"stream\r?\n(.*?)\r?\nendstream", contenido, re.S):
        try:
            texto.append(zlib.decompress(flujo).decode("latin-1"))
        except zlib.error:
            continue
    return "".join(texto)


def _paginas(contenido: bytes) -> int:
    return len(re.findall(rb"/Type /Page\b(?!s)", contenido))


def test_descarga_el_reporte_con_materiales_pendientes_fotos_y_guia(api, db, h):
    c = _cotizacion(db)
    ids = _ids(db, c)
    assert _despacho(api, h, c.id, {**TRAZABILIDAD, "items": _items_despacho(db, c)}).status_code == 201
    items = [
        {"material_id": ids["CLAMP_F"], "observacion": "Llegan en el segundo viaje"},
        {"material_id": ids["VAR1350"], "cantidad_recibida": 374},
        {"material_id": ids["VAR1650"], "cantidad_recibida": 350, "observacion": "Dos varillas dobladas"},
    ]
    fotos = [("llegada.jpg", _imagen("JPEG", "orange")), ("atados.png", _imagen("PNG", "gray", (300, 500)))]
    r = _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": items}, fotos, _guia())
    assert r.status_code == 201, r.text

    r = api.get(f"/api/validacion/cotizaciones/{c.id}/recepcion/pdf", headers=h)

    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert "Recepci%C3%B3n%20CT-901-2026.pdf" in r.headers["content-disposition"]
    assert r.content.startswith(b"%PDF")
    texto = _texto_pdf(r.content)
    for frase in ("CT-901-2026", "Ing. P", "Dos varillas dobladas", "1 de 3 materiales completos, 2 pendientes", "Despachado", "Pendiente", "CLAMP_F",
                  "Llegan en el segundo viaje", "Empaque y calidad", "GU", "guia-firmada.jpg"):
        assert frase in texto, frase
    assert "LOG" not in texto
    assert r.content.count(b"/Subtype /Image") >= 4, "el logo, las dos fotos y la guía"
    assert _paginas(r.content) >= 2, "la guía va en su propia página"


def test_el_reporte_junta_las_entregas_con_la_guia_de_cada_una(db, api, h):
    c = _cotizacion(db, {"VAR1650": 100, "LOG": 1})
    assert _despacho(api, h, c.id, {**TRAZABILIDAD, "items": _items_despacho(db, c)}).status_code == 201
    vid = _ids(db, c)["VAR1650"]
    for numero, (cantidad, nota) in enumerate([(60, "Faltan cuarenta"), (40, None)], start=1):
        items = [{"material_id": vid, "cantidad_recibida": cantidad, "observacion": nota}]
        datos = {"numero": numero, "recibido_por": "Ing. Pérez", "items": items}
        r = _recepcion(api, h, c.id, datos, None, (f"guia-{numero}.jpg", _guia()[1]))
        assert r.status_code == 201, r.text
    contenido = reporte_recepcion.generar_pdf(servicio.obtener(db, c.id))
    texto = _texto_pdf(contenido)
    for frase in ("guia-1.jpg", "guia-2.jpg", "1 de 1 materiales completos", "n 1: Faltan"):
        assert frase in texto, frase
    assert _paginas(contenido) == 3, "los materiales y una página por guía"


def test_la_guia_no_sale_entre_las_fotos(db, api, h):
    c = _recibida(api, db, h)
    texto = _texto_pdf(reporte_recepcion.generar_pdf(servicio.obtener(db, c.id)))
    assert "guia-firmada.jpg" in texto
    assert "FOTOS DE LA RECEPCI" not in texto, "sin fotos de evidencia no hay sección de fotos"


def test_recepcion_vieja_sin_guia(db, api, h):
    c = _recibida(api, db, h)
    cotizacion = servicio.obtener(db, c.id)
    for foto in cotizacion.recepciones[0].fotos:
        foto.tipo = "foto"
    texto = _texto_pdf(reporte_recepcion.generar_pdf(cotizacion))
    assert "Esta recepci" in texto and "sin la foto de la gu" in texto
    db.rollback()


def test_textos_fuera_de_latin1_no_rompen_el_pdf(db, api, h):
    c = _recibida(api, db, h, observaciones="Llegó todo — sin novedades “ok” 🚚")
    contenido = reporte_recepcion.generar_pdf(servicio.obtener(db, c.id))
    assert "Lleg" in _texto_pdf(contenido) and "- sin novedades" in _texto_pdf(contenido)


def test_muchos_materiales_pasan_a_otra_pagina(db: Session, api, h):
    cantidades = {"VAR1650": 100, **{f"MAT{i:02d}": i + 1 for i in range(45)}}
    c = _cotizacion(db, cantidades)
    assert _despacho(api, h, c.id, {**TRAZABILIDAD, "items": _items_despacho(db, c)}).status_code == 201
    assert _recepcion(api, h, c.id, {"recibido_por": "Ing. Pérez", "items": _checklist_ok(c)}, None, _guia()).status_code == 201
    contenido = reporte_recepcion.generar_pdf(servicio.obtener(db, c.id))
    assert _paginas(contenido) >= 3, "dos de materiales y una de la guía"


def test_sin_recepcion_responde_409_y_sin_cotizacion_404(api, db, h):
    c = _cotizacion(db)
    r = api.get(f"/api/validacion/cotizaciones/{c.id}/recepcion/pdf", headers=h)
    assert r.status_code == 409 and r.json()["detail"] == "Todavía no se registra la recepción de esta propuesta."
    assert api.get("/api/validacion/cotizaciones/999999/recepcion/pdf", headers=h).status_code == 404


def test_la_foto_del_celular_sale_derecha_segun_el_exif():
    acostada = Image.new("RGB", (400, 300), "red")
    exif = acostada.getexif()
    exif[0x0112] = 6
    salida = io.BytesIO()
    acostada.save(salida, format="JPEG", exif=exif)
    assert reporte_recepcion._preparar(salida.getvalue()).size == (300, 400)


def test_las_fotos_grandes_se_achican_antes_de_entrar_al_pdf():
    grande = _imagen("PNG", "blue", tamano=(4000, 3000))
    assert reporte_recepcion._preparar(grande).size == (2000, 1500)
    transparente = io.BytesIO()
    Image.new("RGBA", (50, 50), (0, 0, 0, 0)).save(transparente, format="PNG")
    assert reporte_recepcion._preparar(transparente.getvalue()).mode == "RGB"
