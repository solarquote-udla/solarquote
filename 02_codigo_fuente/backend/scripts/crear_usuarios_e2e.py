"""
Crea los usuarios con los que corren las pruebas de extremo a extremo.

Lo usa el trabajo e2e del CI, sobre una base desechable, y sirve igual en
local. Lee los correos y claves de las mismas variables que Playwright:

    E2E_EMAIL, E2E_PASSWORD                         Gerente General
    E2E_PRODUCCION_EMAIL, E2E_PRODUCCION_PASSWORD   Personal de Producción (opcional)

Si el usuario ya existe no lo toca. No corre con ENVIRONMENT=production.

Uso (desde la carpeta backend/, después de `alembic upgrade head`):
    python -m scripts.crear_usuarios_e2e
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from sqlalchemy.orm import Session  # noqa: E402

from app.core.config import settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.permisos import CLAVE_GERENTE_GENERAL, CLAVE_PERSONAL_PRODUCCION  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.perfil import Perfil  # noqa: E402
from app.models.usuario import Usuario  # noqa: E402
from app.services.auth import obtener_usuario_por_email  # noqa: E402


def usuarios_desde_entorno(entorno: dict[str, str]) -> list[tuple[str, str, str, str]]:
    usuarios = []
    if not entorno.get("E2E_EMAIL") or not entorno.get("E2E_PASSWORD"):
        raise ValueError("Faltan E2E_EMAIL y E2E_PASSWORD.")
    usuarios.append((CLAVE_GERENTE_GENERAL, "Gerente E2E", entorno["E2E_EMAIL"], entorno["E2E_PASSWORD"]))
    if entorno.get("E2E_PRODUCCION_EMAIL") and entorno.get("E2E_PRODUCCION_PASSWORD"):
        usuarios.append((CLAVE_PERSONAL_PRODUCCION, "Producción E2E", entorno["E2E_PRODUCCION_EMAIL"], entorno["E2E_PRODUCCION_PASSWORD"]))
    return usuarios


def crear_usuarios(db: Session, usuarios: list[tuple[str, str, str, str]]) -> list[str]:
    creados = []
    for clave, nombre, email, password in usuarios:
        email = email.strip().lower()
        if obtener_usuario_por_email(db, email):
            continue
        perfil = db.query(Perfil).filter(Perfil.clave == clave).one_or_none()
        if perfil is None:
            raise ValueError(f"No existe el perfil {clave}. Corre primero: alembic upgrade head")
        db.add(Usuario(
            nombre=nombre,
            email=email,
            password_hash=hash_password(password),
            perfil_id=perfil.id,
            activo=True,
            debe_cambiar_password=False,
        ))
        creados.append(email)
    db.commit()
    return creados


def main() -> int:
    if settings.ENVIRONMENT == "production":
        print("Error: no se crean usuarios de prueba en producción.")
        return 1
    try:
        usuarios = usuarios_desde_entorno(dict(os.environ))
    except ValueError as exc:
        print(f"Error: {exc}")
        return 1
    db = SessionLocal()
    try:
        creados = crear_usuarios(db, usuarios)
    except ValueError as exc:
        print(f"Error: {exc}")
        return 1
    finally:
        db.close()
    print(f"Usuarios creados: {', '.join(creados) or 'ninguno, ya existían'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
