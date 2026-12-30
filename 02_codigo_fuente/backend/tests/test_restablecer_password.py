"""
Restablecer la contraseña por correo (RF-11, DS-10).

Brevo se reemplaza por una función que guarda lo que se le mandó, igual
que en test_proforma_envio_correo.py.
"""

import re
from datetime import datetime, timedelta, timezone

import httpx
import jwt
import pytest

from app.core.config import Settings, settings
from app.core.security import decodificar_access_token
from app.services import correo
from app.services import restablecer_password as servicio
from tests.fabricas import PASSWORD, crear_usuario
from tests.test_proforma_envio_correo import _BrevoFalso, brevo, correo_configurado  # noqa: F401
from tests.test_seguridad import api, cabecera, login  # noqa: F401

NUEVA = "NuevaClave9"


@pytest.fixture(autouse=True)
def _entorno(monkeypatch):
    monkeypatch.setattr(settings, "FRONTEND_URL_PUBLICA", "https://solarquote.example.com/")
    servicio._pedidos.clear()
    yield
    servicio._pedidos.clear()


def pedir(api, email):  # noqa: F811
    return api.post("/api/auth/olvide-password", json={"email": email})


def guardar(api, token, password=NUEVA):  # noqa: F811
    return api.post("/api/auth/restablecer-password", json={"token": token, "password_nueva": password})


def token_del_correo(brevo) -> str:  # noqa: F811
    texto = brevo.llamadas[-1]["json"]["textContent"]
    return re.search(r"https://solarquote\.example\.com/restablecer-password#(\S+)", texto).group(1)


def test_del_correo_a_entrar_con_la_contraseña_nueva(api, db, brevo):  # noqa: F811
    usuario = crear_usuario(
        db,
        intentos_fallidos=2,
        bloqueado_hasta=datetime.now(timezone.utc) + timedelta(minutes=10),
        debe_cambiar_password=True,
    )
    sesion_vieja = cabecera(usuario)

    r = pedir(api, usuario.email.upper())

    assert r.status_code == 200, r.text
    [llamada] = brevo.llamadas
    cuerpo = llamada["json"]
    assert cuerpo["to"] == [{"email": usuario.email, "name": usuario.nombre}]
    assert "attachment" not in cuerpo
    assert "30 minutos" in cuerpo["textContent"]
    token = token_del_correo(brevo)
    enlace = f"https://solarquote.example.com/restablecer-password#{token}"
    assert f'<a href="{enlace}">{enlace}</a>' in cuerpo["htmlContent"]

    assert guardar(api, token).status_code == 204

    entrada = login(api, usuario.email, NUEVA)
    assert entrada.status_code == 200
    assert entrada.json()["usuario"]["debe_cambiar_password"] is False
    assert login(api, usuario.email, PASSWORD).status_code == 401
    assert api.get("/api/auth/yo", headers=sesion_vieja).status_code == 401


def test_pedir_el_enlace_no_cambia_nada_todavia(api, db, brevo):  # noqa: F811
    usuario = crear_usuario(db)
    pedir(api, usuario.email)
    assert login(api, usuario.email).status_code == 200


def test_la_respuesta_no_revela_si_el_correo_existe(api, db, brevo):  # noqa: F811
    activo = crear_usuario(db)
    inactivo = crear_usuario(db, activo=False)

    respuestas = [pedir(api, e) for e in (activo.email, inactivo.email, "nadie@example.com")]

    assert {r.status_code for r in respuestas} == {200}
    assert len({r.text for r in respuestas}) == 1
    assert [c["json"]["to"][0]["email"] for c in brevo.llamadas] == [activo.email]


def test_el_enlace_sirve_una_sola_vez(api, db, brevo):  # noqa: F811
    usuario = crear_usuario(db)
    pedir(api, usuario.email)
    token = token_del_correo(brevo)

    assert guardar(api, token).status_code == 204
    segunda = guardar(api, token, "OtraClave7")

    assert segunda.status_code == 400
    assert segunda.json()["detail"] == "Este enlace ya venció o ya se usó. Pide uno nuevo."
    assert login(api, usuario.email, NUEVA).status_code == 200


def test_el_enlace_vence(api, db, monkeypatch):  # noqa: F811
    usuario = crear_usuario(db)
    monkeypatch.setattr(settings, "MINUTOS_ENLACE_PASSWORD", -1)
    assert guardar(api, servicio.crear_token(usuario)).status_code == 400
    assert login(api, usuario.email).status_code == 200


@pytest.mark.parametrize("cambio", [{"activo": False}, {"email": "otro-correo@example.com"}])
def test_el_enlace_no_sirve_si_la_cuenta_cambio(api, db, cambio):  # noqa: F811
    usuario = crear_usuario(db)
    token = servicio.crear_token(usuario)
    for campo, valor in cambio.items():
        setattr(usuario, campo, valor)
    db.commit()
    assert guardar(api, token).status_code == 400


def test_ni_el_token_del_login_ni_uno_firmado_con_otra_clave_sirven(api, db):  # noqa: F811
    usuario = crear_usuario(db)
    de_sesion = cabecera(usuario)["Authorization"].removeprefix("Bearer ")
    datos = jwt.decode(servicio.crear_token(usuario), options={"verify_signature": False})
    ajeno = jwt.encode(datos, "otra-clave-que-no-es-la-del-sistema", algorithm="HS256")

    for token in (de_sesion, ajeno, "cualquier-cosa", ""):
        assert guardar(api, token).status_code == 400


def test_el_enlace_no_sirve_para_entrar_al_sistema(api, db):  # noqa: F811
    token = servicio.crear_token(crear_usuario(db))
    assert decodificar_access_token(token) is None
    assert api.get("/api/auth/yo", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_la_contraseña_nueva_cumple_la_politica(api, db):  # noqa: F811
    usuario = crear_usuario(db)
    token = servicio.crear_token(usuario)
    assert guardar(api, token, "corta1").status_code == 422
    assert guardar(api, token, "sololetras").status_code == 422
    assert guardar(api, token).status_code == 204, "un intento rechazado no gasta el enlace"


def test_maximo_de_pedidos_por_hora_exista_o_no_el_correo(api, db, brevo):  # noqa: F811
    usuario = crear_usuario(db)
    for email in (usuario.email, "nadie@example.com"):
        for _ in range(servicio.MAX_PEDIDOS_POR_HORA):
            assert pedir(api, email).status_code == 200
        assert pedir(api, email).status_code == 429
    assert len(brevo.llamadas) == servicio.MAX_PEDIDOS_POR_HORA

    hace_una_hora = datetime.now(timezone.utc) - servicio.VENTANA
    servicio._pedidos[usuario.email] = [hace_una_hora] * servicio.MAX_PEDIDOS_POR_HORA
    assert pedir(api, usuario.email).status_code == 200


def test_sin_correo_configurado_dice_a_quien_acudir(api, db, monkeypatch):  # noqa: F811
    monkeypatch.setattr(settings, "CORREO_BREVO_API_KEY", None)
    r = pedir(api, crear_usuario(db).email)
    assert r.status_code == 503
    assert "otro Gerente General" in r.json()["detail"]


def test_si_brevo_falla_responde_igual_y_queda_en_el_log(api, db, monkeypatch, correo_configurado, caplog):  # noqa: F811
    monkeypatch.setattr(httpx, "post", _BrevoFalso(error=httpx.ConnectError("sin red")))
    usuario = crear_usuario(db)

    r = pedir(api, usuario.email)

    assert r.status_code == 200
    assert f"usuario {usuario.id}" in caplog.text


def test_la_direccion_del_enlace_sale_de_la_configuracion() -> None:
    base = {"DATABASE_URL": "postgresql://x/y", "SECRET_KEY": "x", "CALC_SERVICE_SECRET": "x", "_env_file": None}
    cors = "https://produccion.example.com, http://localhost:5173"
    assert Settings(**base, CORS_ORIGINS=cors, FRONTEND_URL_PUBLICA="").url_frontend == "https://produccion.example.com"
    assert Settings(**base, CORS_ORIGINS=cors, FRONTEND_URL_PUBLICA="https://a.ec/").url_frontend == "https://a.ec"
    assert Settings(**base, CORS_ORIGINS="*", FRONTEND_URL_PUBLICA="").url_frontend == ""


def test_el_enlace_en_html_no_arrastra_la_puntuacion() -> None:
    assert correo._html("Entra a https://a.ec/x?a=1&b=2.") == (
        '<p>Entra a <a href="https://a.ec/x?a=1&amp;b=2">https://a.ec/x?a=1&amp;b=2</a>.</p>'
    )
