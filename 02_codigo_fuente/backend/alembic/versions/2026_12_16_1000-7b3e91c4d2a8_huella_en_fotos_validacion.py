"""huella en fotos_validacion

Revisión de Anita del 16 de diciembre: si el operario sube una foto que
ya usó en otro despacho, la foto no prueba nada del lote de hoy. La
huella es el SHA-256 del archivo; con ella el sistema avisa cuando la
misma foto vuelve a subirse. Las fotos que ya están en la base reciben su
huella aquí mismo, para que también cuenten.

Revision ID: 7b3e91c4d2a8
Revises: 2d559ddac5ee
Create Date: 2026-12-16 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "7b3e91c4d2a8"
down_revision: str | None = "2d559ddac5ee"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("fotos_validacion", sa.Column("huella", sa.String(length=64), nullable=True))
    op.execute("UPDATE fotos_validacion SET huella = encode(sha256(contenido), 'hex')")
    op.create_index("ix_fotos_validacion_huella", "fotos_validacion", ["huella"])


def downgrade() -> None:
    op.drop_index("ix_fotos_validacion_huella", table_name="fotos_validacion")
    op.drop_column("fotos_validacion", "huella")
