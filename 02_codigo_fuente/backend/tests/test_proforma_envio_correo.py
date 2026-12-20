"""
Envío de la proforma por correo con el PDF adjunto (API de Brevo).

No se llama a Brevo: `httpx.post` se reemplaza por una función que
guarda lo que se le mandó y responde como Brevo.
"""

import base64

import httpx
import pytest

from app.core.permisos import Permiso
from app.services import correo
from tests.fabricas import crear_usuario, perfil_personalizado
from tests.test_proforma_documentos import _cotizacion_con_materiales, datos_oferente, settings  # noqa: F401
from tests.test_varios_inversores import _cabecera, api, h  # noqa: F401


class _BrevoFalso:
    def __init__(self, codigo: int = 201, cuerpo: dict | None = None, error: Exception | None = None) -> None:
        self.codigo = codigo
        self.cuerpo = cuerpo if cuerpo is not None else {"messageId": "<id-de-prueba@brevo>"}
        self.error = error
        self.llamadas: list[dict] = []

    def __call__(self, url, *, json, headers, timeout):
        self.llamadas.append({"url": url, "json": json, "headers": headers})
        if self.error:
            raise self.error
        return httpx.Response(self.codigo, json=self.cuerpo)


@pytest.fixture
def correo_configurado(monkeypatch):
    monkeypatch.setattr(settings, "CORREO_BREVO_API_KEY", "clave-de-prueba")
    monkeypatch.setattr(settings, "CORREO_REMITENTE", "cotizaciones@example.com")
    monkeypatch.setattr(settings, "CORREO_REMITENTE_NOMBRE", "HEXtructure")
    monkeypatch.setattr(settings, "CORREO_RESPONDER_A", "")


@pytest.fixture
def brevo(monkeypatch, correo_configurado):
    falso = _BrevoFalso()
    monkeypatch.setattr(httpx, "post", falso)
    return falso


def test_envia_el_pdf_al_correo_del_cliente_y_la_marca_enviada(api, db, h, brevo, datos_oferente) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db)
    assert cotizacion.enviada_at is None

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h)

    assert r.status_code == 200, r.text
    assert r.json()["enviada_at"] is not None
    assert len(brevo.llamadas) == 1
    llamada = brevo.llamadas[0]
    assert llamada["url"] == "https://api.brevo.com/v3/smtp/email"
    assert llamada["headers"]["api-key"] == "clave-de-prueba"
    cuerpo = llamada["json"]
    assert cuerpo["sender"] == {"email": "cotizaciones@example.com", "name": "HEXtructure"}
    assert cuerpo["to"] == [{"email": "proyectos@solarandes.ec", "name": "SolarAndes Instalaciones"}]
    assert cuerpo["subject"] == "Cotización CT-130-2026 - HEXtructure"
    assert cuerpo["replyTo"] == {"email": "prueba@example.com"}
    assert cuerpo["textContent"].startswith("Estimado/a SolarAndes Instalaciones:")
    assert "Adjunto la proforma CT-130-2026 solicitada." in cuerpo["textContent"]
    assert "Representante de Prueba" in cuerpo["textContent"]
    assert "<p>Estimado/a SolarAndes Instalaciones:</p>" in cuerpo["htmlContent"]
    [adjunto] = cuerpo["attachment"]
    assert adjunto["name"] == "Proforma CT-130-2026.pdf"
    assert base64.b64decode(adjunto["content"]).startswith(b"%PDF-")


def test_otro_destinatario_y_mensaje_propio(api, db, h, brevo, datos_oferente) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db)

    r = api.post(
        f"/api/cotizaciones/{cotizacion.id}/enviar-correo",
        headers=h,
        json={"destinatario": "compras@otra.ec", "mensaje": "Estimado Juan:\n\nAdjunto la proforma <final>."},
    )

    assert r.status_code == 200, r.text
    cuerpo = brevo.llamadas[0]["json"]
    assert cuerpo["to"][0]["email"] == "compras@otra.ec"
    assert cuerpo["textContent"] == "Estimado Juan:\n\nAdjunto la proforma <final>."
    assert "&lt;final&gt;" in cuerpo["htmlContent"]


def test_responder_a_configurado_gana_sobre_el_correo_de_hextructure(
    api, db, h, brevo, datos_oferente, monkeypatch  # noqa: F811
) -> None:
    monkeypatch.setattr(settings, "CORREO_RESPONDER_A", "ventas@example.com")
    cotizacion = _cotizacion_con_materiales(db)

    api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h)

    assert brevo.llamadas[0]["json"]["replyTo"] == {"email": "ventas@example.com"}


def test_reenviar_no_cambia_la_fecha_del_primer_envio(api, db, h, brevo) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db)

    primera = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h).json()["enviada_at"]
    segunda = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h)

    assert segunda.status_code == 200
    assert segunda.json()["enviada_at"] == primera
    assert len(brevo.llamadas) == 2


def test_sin_correo_del_cliente_responde_422_y_no_llama_a_brevo(api, db, h, brevo) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db, cliente_email=None)

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h)

    assert r.status_code == 422
    assert "no tiene correo" in r.json()["detail"]
    assert brevo.llamadas == []


def test_destinatario_que_no_es_correo_responde_422(api, db, h, brevo) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db)

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h, json={"destinatario": "no-es-correo"})

    assert r.status_code == 422
    assert brevo.llamadas == []


def test_sin_configurar_responde_503_y_no_la_marca_enviada(api, db, h, monkeypatch) -> None:  # noqa: F811
    monkeypatch.setattr(settings, "CORREO_BREVO_API_KEY", None)
    falso = _BrevoFalso()
    monkeypatch.setattr(httpx, "post", falso)
    cotizacion = _cotizacion_con_materiales(db)

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h)

    assert r.status_code == 503
    assert "CORREO_BREVO_API_KEY" in r.json()["detail"]
    assert falso.llamadas == []
    db.refresh(cotizacion)
    assert cotizacion.enviada_at is None


def test_brevo_rechaza_responde_502_y_no_la_marca_enviada(api, db, h, monkeypatch, correo_configurado, caplog) -> None:  # noqa: F811
    monkeypatch.setattr(httpx, "post", _BrevoFalso(codigo=400, cuerpo={"code": "invalid_parameter", "message": "cuenta-x"}))
    cotizacion = _cotizacion_con_materiales(db)

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h)

    assert r.status_code == 502
    assert r.json()["detail"] == "No se pudo enviar el correo. Inténtalo de nuevo en unos minutos."
    assert "cuenta-x" in caplog.text, "el detalle de Brevo queda en el log"
    db.refresh(cotizacion)
    assert cotizacion.enviada_at is None


def test_sin_conexion_con_brevo_responde_502(api, db, h, monkeypatch, correo_configurado) -> None:  # noqa: F811
    monkeypatch.setattr(httpx, "post", _BrevoFalso(error=httpx.ConnectError("sin red")))
    cotizacion = _cotizacion_con_materiales(db)

    r = api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=h)

    assert r.status_code == 502
    assert r.json()["detail"] == "No se pudo enviar el correo. Inténtalo de nuevo en unos minutos."
    assert "sin red" not in r.text


def test_404_si_no_existe(api, h, brevo) -> None:  # noqa: F811
    assert api.post("/api/cotizaciones/999999/enviar-correo", headers=h).status_code == 404
    assert brevo.llamadas == []


def test_exige_el_permiso_del_historial(api, db, brevo) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db)

    con_historial = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.HISTORIAL)))
    assert api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=con_historial).status_code == 200

    sin_permiso = _cabecera(crear_usuario(db, perfil=perfil_personalizado(db, Permiso.CLIENTES)))
    assert api.post(f"/api/cotizaciones/{cotizacion.id}/enviar-correo", headers=sin_permiso).status_code == 403


def test_correo_configurado_necesita_clave_y_remitente(monkeypatch) -> None:
    monkeypatch.setattr(settings, "CORREO_BREVO_API_KEY", "clave")
    monkeypatch.setattr(settings, "CORREO_REMITENTE", "")
    assert not correo.correo_configurado()
    monkeypatch.setattr(settings, "CORREO_REMITENTE", "cotizaciones@example.com")
    assert correo.correo_configurado()
