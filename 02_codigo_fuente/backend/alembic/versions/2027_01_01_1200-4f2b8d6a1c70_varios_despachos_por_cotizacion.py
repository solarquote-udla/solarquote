"""varios despachos por cotizacion

Pedido de Santiago (30 de diciembre): a veces el lote no sale completo,
por ejemplo cuando los clamps todavía no llegan, y lo que falta se envía
después. Una cotización pasa a tener varios despachos, numerados 1, 2,
3... El número es único dentro de la cotización: si la misma
confirmación llega dos veces, no se guarda dos veces. Los despachos que
ya existen quedan como el número 1.

El downgrade vuelve a exigir un solo despacho por cotización, así que
falla si alguna ya tiene más de uno: hay que decidir antes qué hacer con
ellos.

Revision ID: 4f2b8d6a1c70
Revises: 3e9a7c5d1f48
Create Date: 2027-01-01 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "4f2b8d6a1c70"
down_revision: str | None = "3e9a7c5d1f48"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("despachos", sa.Column("numero", sa.Integer(), server_default="1", nullable=False))
    op.drop_index("ix_despachos_cotizacion_id", table_name="despachos")
    op.create_index("ix_despachos_cotizacion_id", "despachos", ["cotizacion_id"])
    op.create_unique_constraint("uq_despachos_cotizacion_numero", "despachos", ["cotizacion_id", "numero"])


def downgrade() -> None:
    op.drop_constraint("uq_despachos_cotizacion_numero", "despachos", type_="unique")
    op.drop_index("ix_despachos_cotizacion_id", table_name="despachos")
    op.create_index("ix_despachos_cotizacion_id", "despachos", ["cotizacion_id"], unique=True)
    op.drop_column("despachos", "numero")
