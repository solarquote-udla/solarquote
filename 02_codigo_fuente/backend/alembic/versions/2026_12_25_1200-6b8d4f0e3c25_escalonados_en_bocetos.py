"""escalonados en bocetos

Sesión con Santi del 24 de diciembre: los bloques escalonados de un plano
son una sola estructura y sus partes comparten soportes. ia-service los
describe por línea de soporte y calc-service los cotiza así, en vez de
sumar sus partes rectangulares. Es nulo si no hay escalonados, si el
boceto se leyó con IA o si el Gerente cambió los tipos de bloque.

Revision ID: 6b8d4f0e3c25
Revises: 5a7c3e9d2b14
Create Date: 2026-12-25 12:00:00
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "6b8d4f0e3c25"
down_revision: str | None = "5a7c3e9d2b14"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("bocetos", sa.Column("escalonados", postgresql.JSONB(astext_type=sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column("bocetos", "escalonados")
