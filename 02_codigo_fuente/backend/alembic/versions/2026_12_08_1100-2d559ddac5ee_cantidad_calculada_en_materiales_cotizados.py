"""cantidad_calculada en materiales_cotizados

Segundo paso de "editar la cotización emitida" (pedido de Joseph, 8 de
diciembre): poder corregir la cantidad de un material ya puesto (ej.
SOP_V_E en 349 en vez de los 348 que dio la fórmula, caso real de la
proforma del caso de referencia) y quitar uno agregado a mano por error.

`cantidad_calculada` guarda la cantidad original de la fórmula (o del
cargo fijo, como LOG) aparte de `cantidad`, para poder seguir mostrando
"349 (fórmula: 348)" después de corregirla. Todas las filas que ya
existen vinieron de `crear_cotizacion` (la fórmula): `agregar_material`,
el único camino que deja una línea sin cantidad de fórmula, es parte de
este mismo cambio, así que no hay filas viejas agregadas a mano que
distinguir.

Revision ID: 2d559ddac5ee
Revises: c2a6f81d93e4
Create Date: 2026-12-08 11:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "2d559ddac5ee"
down_revision: str | None = "c2a6f81d93e4"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("materiales_cotizados", sa.Column("cantidad_calculada", sa.Integer(), nullable=True))
    op.execute("UPDATE materiales_cotizados SET cantidad_calculada = cantidad")


def downgrade() -> None:
    op.drop_column("materiales_cotizados", "cantidad_calculada")
