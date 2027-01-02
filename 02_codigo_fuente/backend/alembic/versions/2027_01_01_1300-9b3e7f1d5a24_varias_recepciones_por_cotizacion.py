"""varias recepciones por cotizacion

Pedido de Santiago (30 de diciembre): el sistema decide si un material
está OK o pendiente, y no puede quedar OK si falta despacharlo o
recibirlo. Como lo que falta llega después, una cotización pasa a tener
varias recepciones, numeradas igual que los despachos, cada una con su
guía de remisión firmada.

Un material pendiente ahora puede llevar la cantidad que sí llegó. El
estado "diferencia" se queda solo para las recepciones que ya existen.

El downgrade vuelve a exigir una sola recepción por cotización, así que
falla si alguna ya tiene más de una. Los pendientes con cantidad pasan a
"diferencia", o a pendiente sin cantidad si llegó todo lo de ese envío.

Revision ID: 9b3e7f1d5a24
Revises: 4f2b8d6a1c70
Create Date: 2027-01-01 13:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "9b3e7f1d5a24"
down_revision: str | None = "4f2b8d6a1c70"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

OK_Y_DIFERENCIA = (
    "(estado = 'ok' AND cantidad_recibida = cantidad_esperada)"
    " OR (estado = 'diferencia' AND cantidad_recibida IS NOT NULL AND cantidad_recibida >= 0"
    " AND cantidad_recibida <> cantidad_esperada AND length(trim(observacion)) > 0)"
)
PENDIENTE_ANTES = " OR (estado = 'pendiente' AND cantidad_recibida IS NULL)"
PENDIENTE_AHORA = (
    " OR (estado = 'pendiente' AND (cantidad_recibida IS NULL"
    " OR (cantidad_recibida >= 0 AND cantidad_recibida <= cantidad_esperada)))"
)


def _cambiar_coherencia(regla: str) -> None:
    op.create_check_constraint("ck_items_recepcion_coherencia", "items_recepcion", regla)


def upgrade() -> None:
    op.add_column("recepciones", sa.Column("numero", sa.Integer(), server_default="1", nullable=False))
    op.drop_index("ix_recepciones_cotizacion_id", table_name="recepciones")
    op.create_index("ix_recepciones_cotizacion_id", "recepciones", ["cotizacion_id"])
    op.create_unique_constraint("uq_recepciones_cotizacion_numero", "recepciones", ["cotizacion_id", "numero"])
    op.drop_constraint("ck_items_recepcion_coherencia", "items_recepcion", type_="check")
    _cambiar_coherencia(OK_Y_DIFERENCIA + PENDIENTE_AHORA)


def downgrade() -> None:
    op.drop_constraint("ck_items_recepcion_coherencia", "items_recepcion", type_="check")
    op.execute(
        "UPDATE items_recepcion SET estado = 'diferencia',"
        " observacion = coalesce(nullif(trim(observacion), ''), 'Llegó una parte')"
        " WHERE estado = 'pendiente' AND cantidad_recibida <> cantidad_esperada"
    )
    op.execute("UPDATE items_recepcion SET cantidad_recibida = NULL WHERE estado = 'pendiente'")
    _cambiar_coherencia(OK_Y_DIFERENCIA + PENDIENTE_ANTES)
    op.drop_constraint("uq_recepciones_cotizacion_numero", "recepciones", type_="unique")
    op.drop_index("ix_recepciones_cotizacion_id", table_name="recepciones")
    op.create_index("ix_recepciones_cotizacion_id", "recepciones", ["cotizacion_id"], unique=True)
    op.drop_column("recepciones", "numero")
