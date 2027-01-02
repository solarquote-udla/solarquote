"""cancelada_at en cotizaciones

Un proyecto con la proforma enviada o con material despachado no se
elimina: se cancela y queda en el historial. La etapa a la que llegó
(cotizada, despachada, recibida) se conserva en `estado`.

Revision ID: 3e9a7c5d1f48
Revises: 6b8d4f0e3c25
Create Date: 2026-12-30 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "3e9a7c5d1f48"
down_revision: str | None = "6b8d4f0e3c25"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("cotizaciones", sa.Column("cancelada_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("cotizaciones", sa.Column("cancelada_por_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "cotizaciones_cancelada_por_id_fkey", "cotizaciones", "usuarios", ["cancelada_por_id"], ["id"]
    )
    op.create_check_constraint(
        "ck_cotizaciones_cancelacion", "cotizaciones", "cancelada_at IS NULL OR estado <> 'instalada'"
    )


def downgrade() -> None:
    op.drop_constraint("ck_cotizaciones_cancelacion", "cotizaciones", type_="check")
    op.drop_constraint("cotizaciones_cancelada_por_id_fkey", "cotizaciones", type_="foreignkey")
    op.drop_column("cotizaciones", "cancelada_por_id")
    op.drop_column("cotizaciones", "cancelada_at")
