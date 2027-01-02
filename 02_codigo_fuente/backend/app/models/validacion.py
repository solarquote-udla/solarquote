"""
Validación de materiales (RF-14, RF-15 y RF-16).

Cinco tablas:

  despachos          cada despacho en planta de una cotización (RF-14)
  items_despacho     cuánto se cotizó y cuánto salió de cada material
  recepciones        cada recepción en terreno de lo despachado (RF-15)
  items_recepcion    lo que venía en camino, lo que llegó y el estado
  fotos_validacion   las fotos del lote o de la recepción, como evidencia

El lote es la cotización completa, pero puede salir en varios despachos:
si falta un material, se envía en el siguiente (pedido de Santiago del 30
de diciembre). Pasa lo mismo con las recepciones: cada envío trae su guía
de remisión firmada. Unos y otras se numeran 1, 2, 3... dentro de la
cotización, y la propuesta queda recibida cuando llegó todo lo cotizado.

Los ítems copian el código y el nombre del material: el reporte de un
despacho no debe cambiar si después se renombra el material en el
catálogo, igual que la cotización conserva sus precios.

El estado de la propuesta (RF-16) vive en `cotizaciones.estado` y su
línea de tiempo se arma con las fechas de estas tablas: cotizada (la
cotización), despachada (el primer despacho), recibida (la recepción que
completó el lote) e instalada (`cotizaciones.instalada_at`).
"""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, LargeBinary, String, Text, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, deferred, mapped_column, relationship

from app.core.database import Base

ESTADOS_ITEM_RECEPCION = ("ok", "diferencia", "pendiente")


class Despacho(Base):
    __tablename__ = "despachos"
    __table_args__ = (UniqueConstraint("cotizacion_id", "numero", name="uq_despachos_cotizacion_numero"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    cotizacion_id: Mapped[int] = mapped_column(
        ForeignKey("cotizaciones.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # 1 para el primero de la cotización, 2 para el que completa lo que faltó...
    numero: Mapped[int] = mapped_column(nullable=False, default=1, server_default="1")
    # Quién registró el despacho en el sistema
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"), nullable=False)

    # Encargado de empaque y calidad: el nombre del usuario conectado al
    # registrar (plan del 19/12 con Santi). Se guarda el nombre para que el
    # reporte no cambie si después se edita el usuario.
    encargado: Mapped[str] = mapped_column(String(120), nullable=False)
    destino: Mapped[str] = mapped_column(String(200), nullable=False)

    # Obligatoria cuando alguna cantidad despachada difiere de la cotizada
    justificacion: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    items: Mapped[list["ItemDespacho"]] = relationship(
        back_populates="despacho", cascade="all, delete-orphan", order_by="ItemDespacho.id"
    )
    fotos: Mapped[list["FotoValidacion"]] = relationship(
        back_populates="despacho", cascade="all, delete-orphan", order_by="FotoValidacion.id"
    )
    usuario: Mapped["Usuario"] = relationship()  # noqa: F821

    def __repr__(self) -> str:
        return f"<Despacho {self.numero} cotizacion={self.cotizacion_id}>"


class ItemDespacho(Base):
    __tablename__ = "items_despacho"
    __table_args__ = (
        UniqueConstraint("despacho_id", "material_id", name="uq_items_despacho_material"),
        CheckConstraint("cantidad_cotizada >= 0", name="ck_items_despacho_cotizada"),
        CheckConstraint("cantidad_despachada >= 0", name="ck_items_despacho_despachada"),
        CheckConstraint("conteo_ia IS NULL OR conteo_ia >= 0", name="ck_items_despacho_conteo_ia"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    despacho_id: Mapped[int] = mapped_column(ForeignKey("despachos.id", ondelete="CASCADE"), nullable=False, index=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("materiales.id"), nullable=False)
    codigo: Mapped[str] = mapped_column(String(30), nullable=False)
    nombre: Mapped[str] = mapped_column(String(150), nullable=False)
    cantidad_cotizada: Mapped[int] = mapped_column(nullable=False)
    cantidad_despachada: Mapped[int] = mapped_column(nullable=False)
    # Suma de los conteos de la IA en las fotos de este material, si se usó
    conteo_ia: Mapped[int | None] = mapped_column(nullable=True)

    despacho: Mapped[Despacho] = relationship(back_populates="items")


class Recepcion(Base):
    __tablename__ = "recepciones"
    __table_args__ = (UniqueConstraint("cotizacion_id", "numero", name="uq_recepciones_cotizacion_numero"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    cotizacion_id: Mapped[int] = mapped_column(
        ForeignKey("cotizaciones.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # 1 para la primera de la cotización, 2 para la que trae lo que faltó...
    numero: Mapped[int] = mapped_column(nullable=False, default=1, server_default="1")
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuarios.id"), nullable=False)
    # Quién recibió en terreno: el instalador o el operario, con o sin usuario
    recibido_por: Mapped[str] = mapped_column(String(120), nullable=False)
    observaciones: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    items: Mapped[list["ItemRecepcion"]] = relationship(
        back_populates="recepcion", cascade="all, delete-orphan", order_by="ItemRecepcion.id"
    )
    fotos: Mapped[list["FotoValidacion"]] = relationship(
        back_populates="recepcion", cascade="all, delete-orphan", order_by="FotoValidacion.id"
    )
    usuario: Mapped["Usuario"] = relationship()  # noqa: F821

    def __repr__(self) -> str:
        return f"<Recepcion {self.numero} cotizacion={self.cotizacion_id}>"


class ItemRecepcion(Base):
    __tablename__ = "items_recepcion"
    __table_args__ = (
        UniqueConstraint("recepcion_id", "material_id", name="uq_items_recepcion_material"),
        CheckConstraint("cantidad_esperada >= 0", name="ck_items_recepcion_esperada"),
        CheckConstraint("estado IN ('ok', 'diferencia', 'pendiente')", name="ck_items_recepcion_estado"),
        # El estado lo pone el sistema. OK: con esta entrega el material quedó
        # completo. Pendiente: falta despachar o recibir una parte; lleva lo que
        # llegó, o nada si no se revisó. Diferencia: recepciones de 2026, cuando
        # el estado se elegía a mano.
        CheckConstraint(
            "(estado = 'ok' AND cantidad_recibida = cantidad_esperada)"
            " OR (estado = 'diferencia' AND cantidad_recibida IS NOT NULL AND cantidad_recibida >= 0"
            " AND cantidad_recibida <> cantidad_esperada AND length(trim(observacion)) > 0)"
            " OR (estado = 'pendiente' AND (cantidad_recibida IS NULL"
            " OR (cantidad_recibida >= 0 AND cantidad_recibida <= cantidad_esperada)))",
            name="ck_items_recepcion_coherencia",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    recepcion_id: Mapped[int] = mapped_column(ForeignKey("recepciones.id", ondelete="CASCADE"), nullable=False, index=True)
    material_id: Mapped[int] = mapped_column(ForeignKey("materiales.id"), nullable=False)
    codigo: Mapped[str] = mapped_column(String(30), nullable=False)
    nombre: Mapped[str] = mapped_column(String(150), nullable=False)
    # Lo que salió de planta según el despacho
    cantidad_esperada: Mapped[int] = mapped_column(nullable=False)
    cantidad_recibida: Mapped[int | None] = mapped_column(nullable=True)
    estado: Mapped[str] = mapped_column(String(10), nullable=False)
    observacion: Mapped[str | None] = mapped_column(String(500), nullable=True)

    recepcion: Mapped[Recepcion] = relationship(back_populates="items")


class FotoValidacion(Base):
    """
    Foto del lote en el despacho (con el material que muestra y lo que
    contó la IA), evidencia de la recepción o la guía de remisión firmada
    por el comprador (tipo "guia", una por recepción). Se guarda en la
    base, como el boceto: pesan poco y así el respaldo incluye todo.
    """

    __tablename__ = "fotos_validacion"
    __table_args__ = (
        CheckConstraint(
            "(despacho_id IS NOT NULL AND recepcion_id IS NULL) OR (despacho_id IS NULL AND recepcion_id IS NOT NULL)",
            name="ck_fotos_validacion_un_dueno",
        ),
        CheckConstraint("formato IN ('png', 'jpg')", name="ck_fotos_validacion_formato"),
        CheckConstraint(
            "tipo = 'foto' OR (tipo = 'guia' AND recepcion_id IS NOT NULL)", name="ck_fotos_validacion_tipo"
        ),
        Index(
            "uq_fotos_validacion_una_guia",
            "recepcion_id",
            unique=True,
            postgresql_where=text("tipo = 'guia'"),
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    despacho_id: Mapped[int | None] = mapped_column(ForeignKey("despachos.id", ondelete="CASCADE"), nullable=True, index=True)
    recepcion_id: Mapped[int | None] = mapped_column(
        ForeignKey("recepciones.id", ondelete="CASCADE"), nullable=True, index=True
    )
    # En el despacho: el material que aparece en la foto
    material_id: Mapped[int | None] = mapped_column(ForeignKey("materiales.id"), nullable=True)
    nombre_archivo: Mapped[str] = mapped_column(String(255), nullable=False)
    formato: Mapped[str] = mapped_column(String(4), nullable=False)
    tamano_bytes: Mapped[int] = mapped_column(nullable=False)
    contenido: Mapped[bytes] = deferred(mapped_column(LargeBinary, nullable=False))
    # SHA-256 del archivo: sirve para avisar si alguien sube otra vez una foto ya usada
    huella: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    # "guia": la guía de remisión firmada, que reemplaza la firma en la recepción (CC-17)
    tipo: Mapped[str] = mapped_column(String(5), nullable=False, server_default="foto")
    conteo_ia: Mapped[int | None] = mapped_column(nullable=True)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    despacho: Mapped[Despacho | None] = relationship(back_populates="fotos")
    recepcion: Mapped[Recepcion | None] = relationship(back_populates="fotos")
