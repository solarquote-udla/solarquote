"""enviada_at en cotizaciones

Primer paso de "editar la cotización emitida" (pedido de Joseph, 7 de
diciembre): mientras la proforma no se haya enviado al cliente, sus
condiciones y materiales se pueden corregir. `enviada_at` lo marca un
endpoint nuevo que llama la pantalla cuando el usuario usa "Enviar por
correo" o "Enviar por WhatsApp".

Revision ID: c2a6f81d93e4
Revises: b1f4a9d35c72
Create Date: 2026-12-08 09:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "c2a6f81d93e4"
down_revision: str | None = "b1f4a9d35c72"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("cotizaciones", sa.Column("enviada_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("cotizaciones", "enviada_at")
