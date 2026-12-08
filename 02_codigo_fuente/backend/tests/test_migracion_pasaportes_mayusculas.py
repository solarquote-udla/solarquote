"""
El UPDATE de la migración b1f4a9d35c72 (pasaportes existentes a
mayúsculas): normaliza los que están en minúscula o mixto, y falla si
dos pasaportes ya colisionan al pasarlos a mayúsculas — en vez de
fusionarlos en silencio (pedido de Joseph en la revisión de PR #136).
"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.cliente import Cliente, TipoIdentificacion

SQL = (
    "UPDATE clientes SET identificacion = UPPER(identificacion) "
    "WHERE tipo_identificacion = 'pasaporte' AND identificacion <> UPPER(identificacion)"
)


def _pasaporte(identificacion: str, sufijo: str) -> Cliente:
    return Cliente(
        nombre=f"Cliente {sufijo}",
        tipo_identificacion=TipoIdentificacion.PASAPORTE,
        identificacion=identificacion,
        email=f"{sufijo}@example.com",
        telefono="0991234567",
    )


def test_normaliza_un_pasaporte_en_minusculas(db: Session):
    db.add(_pasaporte("ab12345", "a"))
    db.commit()

    db.execute(text(SQL))
    db.commit()

    assert db.query(Cliente).filter_by(identificacion="AB12345").count() == 1


def test_no_toca_cedula_ni_ruc(db: Session):
    cedula = Cliente(
        nombre="Cliente cédula",
        tipo_identificacion=TipoIdentificacion.CEDULA,
        identificacion="1710034065",
        email="cedula@example.com",
        telefono="0991234567",
    )
    db.add(cedula)
    db.commit()

    db.execute(text(SQL))
    db.commit()

    assert db.get(Cliente, cedula.id).identificacion == "1710034065"


def test_falla_si_dos_pasaportes_ya_colisionan_en_mayusculas(db: Session):
    """No fusiona en silencio: si "ab12345" y "AB12345" ya existen los dos, el UPDATE revienta."""
    db.add(_pasaporte("AB12345", "b"))
    db.add(_pasaporte("ab12345", "c"))
    db.commit()

    with pytest.raises(IntegrityError):
        db.execute(text(SQL))
        db.commit()
    db.rollback()
