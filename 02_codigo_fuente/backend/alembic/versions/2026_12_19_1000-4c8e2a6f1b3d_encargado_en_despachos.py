"""encargado en despachos

Plan del 19 de diciembre con Santi: en planta una sola persona empaca y
revisa la calidad del lote. Los cuatro nombres del despacho (fabricó,
soldó, contó y despachó) pasan a uno solo, el encargado de empaque y
calidad, que es el usuario conectado. Los despachos que ya existen
toman como encargado a quien los despachó.

Revision ID: 4c8e2a6f1b3d
Revises: 7b3e91c4d2a8
Create Date: 2026-12-19 10:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "4c8e2a6f1b3d"
down_revision: str | None = "7b3e91c4d2a8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

ANTERIORES = ("fabricado_por", "soldado_por", "contado_por", "despachado_por")


def upgrade() -> None:
    op.add_column("despachos", sa.Column("encargado", sa.String(length=120), nullable=True))
    op.execute("UPDATE despachos SET encargado = despachado_por")
    op.alter_column("despachos", "encargado", nullable=False)
    for columna in ANTERIORES:
        op.drop_column("despachos", columna)


def downgrade() -> None:
    for columna in ANTERIORES:
        op.add_column("despachos", sa.Column(columna, sa.String(length=120), nullable=True))
        op.execute(f"UPDATE despachos SET {columna} = encargado")
        op.alter_column("despachos", columna, nullable=False)
    op.drop_column("despachos", "encargado")
