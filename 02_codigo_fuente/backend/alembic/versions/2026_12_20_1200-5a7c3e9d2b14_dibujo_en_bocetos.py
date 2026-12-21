"""dibujo en bocetos

Revisión del 16 de diciembre: el navegador no muestra un plano de
AutoCAD, así que en la confirmación del boceto no se veía nada. ia-service
devuelve ahora cada bloque del DXF con sus esquinas para dibujarlo. Es
nulo en imágenes, PDF y en los bocetos cargados antes.

Revision ID: 5a7c3e9d2b14
Revises: 8d1f5b7e3a92
Create Date: 2026-12-20 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "5a7c3e9d2b14"
down_revision: str | None = "8d1f5b7e3a92"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("bocetos", sa.Column("dibujo", postgresql.JSONB(astext_type=sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column("bocetos", "dibujo")
