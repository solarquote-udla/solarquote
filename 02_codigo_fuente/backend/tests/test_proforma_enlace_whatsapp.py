"""
Envío de la proforma por WhatsApp: enlace privado de descarga del PDF que
vence con la validez de la proforma.
"""

from datetime import datetime, timedelta, timezone
from urllib.parse import unquote

import jwt
import pytest

from app.core.fechas import ZONA_ECUADOR
from app.core.permisos import Permiso
from app.core.security import crear_access_token
from app.services import enlace_proforma
from tests.fabricas import crear_usuario, perfil_personalizado
from tests.test_proforma_documentos import _cotizacion_con_materiales, settings
from tests.test_varios_inversores import _cabecera, api, h  # noqa: F401

URL_PUBLICA = "https://backend.example.com"


@pytest.fixture(autouse=True)
def url_publica(monkeypatch):
    monkeypatch.setattr(settings, "BACKEND_URL_PUBLICA", URL_PUBLICA)


def _cotizacion_de(db, dias_atras: int, **campos):
    """Una cotización emitida hace `dias_atras` días (la fábrica las crea todas el 26/10/2026)."""
    cotizacion = _cotizacion_con_materiales(db, **campos)
    cotizacion.created_at = datetime.now(timezone.utc) - timedelta(days=dias_atras)
    db.flush()
    return cotizacion


def _token(enlace: str) -> str:
    return enlace.rsplit("/", 1)[1]


def test_arma_enlace_mensaje_y_whatsapp_y_la_marca_enviada(api, db, h) -> None:  # noqa: F811
    cotizacion = _cotizacion_de(db, 0, validez_dias=15)

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h)

    assert r.status_code == 200, r.text
    datos = r.json()
    assert datos["enlace"].startswith(f"{URL_PUBLICA}/api/proformas/")
    assert datos["telefono"] == "593991234567"
    assert datos["whatsapp_url"].startswith("https://wa.me/593991234567?text=")
    assert unquote(datos["whatsapp_url"].split("?text=", 1)[1]) == datos["mensaje"]
    assert datos["mensaje"].startswith("Buen día, SolarAndes Instalaciones. Le envío la proforma CT-130-2026 de HEXtructure.")
    assert datos["enlace"] in datos["mensaje"]
    assert datos["cotizacion"]["enviada_at"] is not None

    hoy = datetime.now(ZONA_ECUADOR).date()
    vence = datetime.fromisoformat(datos["vence"]).astimezone(ZONA_ECUADOR)
    assert vence.date() == hoy + timedelta(days=15)
    assert (vence.hour, vence.minute) == (23, 59)
    assert enlace_proforma.fecha_corta(vence) in datos["mensaje"]


def test_el_enlace_descarga_el_pdf_sin_sesion(api, db, h) -> None:  # noqa: F811
    cotizacion = _cotizacion_de(db, 0)
    enlace = api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h).json()["enlace"]

    r = api.get(f"/api/proformas/{_token(enlace)}")

    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r.headers["content-disposition"].startswith("inline;")
    assert "Proforma%20CT-130-2026.pdf" in r.headers["content-disposition"]
    assert r.content.startswith(b"%PDF-")


def test_proforma_ya_vencida_no_arma_el_enlace(api, db, h) -> None:  # noqa: F811
    cotizacion = _cotizacion_de(db, 20, validez_dias=15)

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h)

    assert r.status_code == 409
    assert "venció" in r.json()["detail"]
    db.refresh(cotizacion)
    assert cotizacion.enviada_at is None


def test_el_ultimo_dia_de_la_vigencia_todavia_vale(api, db, h) -> None:  # noqa: F811
    cotizacion = _cotizacion_de(db, 15, validez_dias=15)

    assert api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h).status_code == 200


def test_enlace_vencido_muestra_una_pagina_y_no_el_pdf(api, db) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db)
    vencido = jwt.encode(
        {"cot": cotizacion.id, "aud": enlace_proforma.AUDIENCIA, "exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )

    r = api.get(f"/api/proformas/{vencido}")

    assert r.status_code == 410
    assert r.headers["content-type"].startswith("text/html")
    assert "Este enlace ya venció" in r.text


def test_enlace_alterado_no_sirve(api, db, h) -> None:  # noqa: F811
    cotizacion = _cotizacion_de(db, 0)
    otra = _cotizacion_de(db, 0, numero_proforma="CT-131-2026")
    token = _token(api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h).json()["enlace"])
    falso = jwt.encode(
        {"cot": otra.id, "aud": enlace_proforma.AUDIENCIA, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        "otra-clave-que-no-es-la-del-servidor",
        algorithm=settings.ALGORITHM,
    )

    assert api.get(f"/api/proformas/{token[:-3]}abc").status_code == 404
    r = api.get(f"/api/proformas/{falso}")
    assert r.status_code == 404
    assert "Enlace no válido" in r.text


def test_el_token_del_login_no_abre_proformas_ni_al_reves(api, db, h) -> None:  # noqa: F811
    usuario = crear_usuario(db)
    login = crear_access_token(usuario_id=usuario.id, version=usuario.version_token)
    assert api.get(f"/api/proformas/{login}").status_code == 404

    cotizacion = _cotizacion_de(db, 0)
    token = _token(api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h).json()["enlace"])
    assert api.get("/api/cotizaciones", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_cotizacion_borrada_muestra_una_pagina(api, db) -> None:  # noqa: F811
    token = jwt.encode(
        {"cot": 999999, "aud": enlace_proforma.AUDIENCIA, "exp": datetime.now(timezone.utc) + timedelta(days=1)},
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )

    r = api.get(f"/api/proformas/{token}")

    assert r.status_code == 404
    assert "Proforma no disponible" in r.text


def test_telefono_sin_pais_deja_elegir_el_chat(api, db, h) -> None:  # noqa: F811
    cotizacion = _cotizacion_de(db, 0, cliente_telefono="2 600 000")

    datos = api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h).json()

    assert datos["telefono"] is None
    assert datos["whatsapp_url"].startswith("https://wa.me/?text=")


def test_sin_url_publica_usa_la_de_la_peticion(api, db, h, monkeypatch) -> None:  # noqa: F811
    monkeypatch.setattr(settings, "BACKEND_URL_PUBLICA", "")
    cotizacion = _cotizacion_de(db, 0)

    datos = api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=h).json()

    assert datos["enlace"].startswith("http://testserver/api/proformas/")


def test_404_si_no_existe_y_exige_el_permiso_del_historial(api, db, h) -> None:  # noqa: F811
    assert api.post("/api/cotizaciones/999999/enlace-whatsapp", headers=h).status_code == 404

    cotizacion = _cotizacion_de(db, 0)
    sin_permiso = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.CLIENTES)))
    assert api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=sin_permiso).status_code == 403
    con_historial = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.HISTORIAL)))
    assert api.post(f"/api/cotizaciones/{cotizacion.id}/enlace-whatsapp", headers=con_historial).status_code == 200


@pytest.mark.parametrize(
    "telefono,esperado",
    [
        ("099 123 4567", "593991234567"),
        ("991234567", "593991234567"),
        ("+593 99 123 4567", "593991234567"),
        ("+1 (305) 555-0100", "13055550100"),
        ("2 600 000", None),
        ("", None),
        (None, None),
    ],
)
def test_telefono_whatsapp_misma_regla_que_el_frontend(telefono, esperado) -> None:
    assert enlace_proforma.telefono_whatsapp(telefono) == esperado
