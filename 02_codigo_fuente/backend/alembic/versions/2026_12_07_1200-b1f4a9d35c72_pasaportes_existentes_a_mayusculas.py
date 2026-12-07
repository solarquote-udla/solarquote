"""Pasaportes existentes a mayúsculas

Pedido de Joseph en la revisión de PR #136: `validar_identificacion`
ahora normaliza el pasaporte a mayúsculas (antes solo hacía `strip()`),
para que `_buscar_duplicado` (comparación exacta) detecte "ab12345" y
"AB12345" como el mismo documento. Esa normalización no alcanza a los
clientes ya guardados con el pasaporte en minúsculas o mixto.

`identificacion` es única en toda la tabla (sin importar el tipo): si
dos clientes ya tuvieran el mismo pasaporte en mayúsculas distintas
("ab12345" y "AB12345"), este UPDATE chocaría con esa restricción y la
migración fallaría en vez de fusionarlos en silencio — hay que
resolverlo a mano si pasa.

Revision ID: b1f4a9d35c72
Revises: e8902ff5cea3
Create Date: 2026-12-07 12:00:00
"""

from collections.abc import Sequence

from alembic import op

revision: str = "b1f4a9d35c72"
down_revision: str | None = "e8902ff5cea3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        "UPDATE clientes SET identificacion = UPPER(identificacion) "
        "WHERE tipo_identificacion = 'pasaporte' AND identificacion <> UPPER(identificacion)"
    )


def downgrade() -> None:
    # No se puede deshacer: no queda registro de qué mayúsculas tenía
    # cada pasaporte antes de este UPDATE.
    pass
