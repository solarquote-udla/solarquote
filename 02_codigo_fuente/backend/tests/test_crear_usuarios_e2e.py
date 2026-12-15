"""Usuarios de las pruebas de extremo a extremo (scripts/crear_usuarios_e2e.py)."""

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.permisos import CLAVE_GERENTE_GENERAL, CLAVE_PERSONAL_PRODUCCION
from app.core.security import verificar_password
from app.models.usuario import Usuario
from scripts.crear_usuarios_e2e import crear_usuarios, usuarios_desde_entorno
from tests.fabricas import crear_usuario, perfil_gerente, perfil_produccion

ENTORNO = {
    "E2E_EMAIL": "Gerente.E2E@example.com",
    "E2E_PASSWORD": "ClaveE2e2026",
    "E2E_PRODUCCION_EMAIL": "produccion.e2e@example.com",
    "E2E_PRODUCCION_PASSWORD": "ClaveProd2026",
}


def test_sin_gerente_no_arranca():
    with pytest.raises(ValueError, match="E2E_EMAIL"):
        usuarios_desde_entorno({"E2E_PRODUCCION_EMAIL": "p@example.com", "E2E_PRODUCCION_PASSWORD": "x"})


def test_produccion_es_opcional():
    usuarios = usuarios_desde_entorno({"E2E_EMAIL": "g@example.com", "E2E_PASSWORD": "x"})
    assert [u[0] for u in usuarios] == [CLAVE_GERENTE_GENERAL]


def test_crea_gerente_y_produccion_con_su_perfil(db: Session):
    gerente, produccion = perfil_gerente(db), perfil_produccion(db)
    creados = crear_usuarios(db, usuarios_desde_entorno(ENTORNO))
    assert creados == ["gerente.e2e@example.com", "produccion.e2e@example.com"]
    g = db.scalar(select(Usuario).where(Usuario.email == "gerente.e2e@example.com"))
    p = db.scalar(select(Usuario).where(Usuario.email == "produccion.e2e@example.com"))
    assert g.perfil_id == gerente.id and p.perfil_id == produccion.id
    assert verificar_password("ClaveE2e2026", g.password_hash)
    assert not g.debe_cambiar_password and g.activo


def test_no_toca_un_usuario_que_ya_existe(db: Session):
    perfil_produccion(db)
    existente = crear_usuario(db, perfil_gerente(db), email="gerente.e2e@example.com")
    hash_antes = existente.password_hash
    creados = crear_usuarios(db, usuarios_desde_entorno(ENTORNO))
    assert creados == ["produccion.e2e@example.com"]
    assert existente.password_hash == hash_antes


def test_sin_el_perfil_avisa(db: Session):
    with pytest.raises(ValueError, match=CLAVE_PERSONAL_PRODUCCION):
        crear_usuarios(db, [(CLAVE_PERSONAL_PRODUCCION, "P", "p@example.com", "x")])
