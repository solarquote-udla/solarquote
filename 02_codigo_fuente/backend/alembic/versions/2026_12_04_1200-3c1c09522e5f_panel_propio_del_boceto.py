"""Panel propio del boceto

Pedido de Joseph (4 de diciembre de 2026): el boceto podía quedar sin kWp
ni precio por Wp en la proforma si el proyecto no tenía el equipo del
Paso 2 configurado, porque ese exige inversores. `bocetos.panel_id`
deja elegir un panel del catálogo directamente para el boceto, sin pasar
por el equipo. Nulo (el valor con el que queda todo boceto existente) no
cambia nada: `panel_de` sigue cayendo al panel del equipo o al de
referencia como antes.

Revision ID: 3c1c09522e5f
Revises: 718b5137c91c
Create Date: 2026-12-04 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "3c1c09522e5f"
down_revision: str | None = "718b5137c91c"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Aplica los cambios."""
    op.add_column("bocetos", sa.Column("panel_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_bocetos_panel_id_paneles",
        "bocetos",
        "paneles",
        ["panel_id"],
        ["id"],
    )


def downgrade() -> None:
    """Revierte los cambios."""
    op.drop_constraint("fk_bocetos_panel_id_paneles", "bocetos", type_="foreignkey")
    op.drop_column("bocetos", "panel_id")
