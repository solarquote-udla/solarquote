"""Panel Trina Vertex N 720W al catálogo

Pedido de Joseph (4 de diciembre de 2026): el panel de las proformas
reales. Datasheet oficial de Trina Solar (Vertex N TSM-NEG21C.20,
rango 695-720W, variante de 720 W): Voc 49,4 V, Vmp 41,3 V,
2384 × 1303 mm.

Revision ID: e8902ff5cea3
Revises: 3c1c09522e5f
Create Date: 2026-12-04 12:30:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "e8902ff5cea3"
down_revision: str | None = "3c1c09522e5f"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

MARCA = "Trina Solar"
MODELO = "Vertex N TSM-NEG21C.20-720"
POTENCIA_WP = 720
LARGO_MM = 2384
ANCHO_MM = 1303
VOC_V = 49.4
VMP_V = 41.3


def upgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text(
            "INSERT INTO paneles (marca, modelo, potencia_wp, largo_mm, ancho_mm, voc_v, vmp_v, activo) "
            "SELECT :marca, :modelo, :potencia, :largo, :ancho, :voc, :vmp, true "
            "WHERE NOT EXISTS (SELECT 1 FROM paneles WHERE marca = :marca AND modelo = :modelo)"
        ),
        {"marca": MARCA, "modelo": MODELO, "potencia": POTENCIA_WP, "largo": LARGO_MM, "ancho": ANCHO_MM, "voc": VOC_V, "vmp": VMP_V},
    )


def downgrade() -> None:
    bind = op.get_bind()
    bind.execute(
        sa.text("DELETE FROM paneles WHERE marca = :marca AND modelo = :modelo"),
        {"marca": MARCA, "modelo": MODELO},
    )
