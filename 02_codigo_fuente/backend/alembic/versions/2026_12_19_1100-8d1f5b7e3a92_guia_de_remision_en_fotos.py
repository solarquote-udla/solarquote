"""guia de remision en fotos_validacion

CC-17 (19 de diciembre): HEXtructure no va a la obra. El material sale
con una guía de remisión que firma el comprador, y el chofer la devuelve
o manda una foto. Esa foto es la prueba de la recepción, en lugar de una
firma en el celular. Se guarda como una foto más, con tipo "guia", y
solo puede haber una por recepción.

Revision ID: 8d1f5b7e3a92
Revises: 4c8e2a6f1b3d
Create Date: 2026-12-19 11:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "8d1f5b7e3a92"
down_revision: str | None = "4c8e2a6f1b3d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "fotos_validacion", sa.Column("tipo", sa.String(length=5), server_default="foto", nullable=False)
    )
    op.create_check_constraint(
        "ck_fotos_validacion_tipo",
        "fotos_validacion",
        "tipo = 'foto' OR (tipo = 'guia' AND recepcion_id IS NOT NULL)",
    )
    op.create_index(
        "uq_fotos_validacion_una_guia",
        "fotos_validacion",
        ["recepcion_id"],
        unique=True,
        postgresql_where=sa.text("tipo = 'guia'"),
    )


def downgrade() -> None:
    op.drop_index("uq_fotos_validacion_una_guia", table_name="fotos_validacion")
    op.drop_constraint("ck_fotos_validacion_tipo", "fotos_validacion", type_="check")
    op.drop_column("fotos_validacion", "tipo")
