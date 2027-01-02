"""
Modelos de Cotización (Módulo 3: RF-06/RF-07).

Una Cotización agrupa uno o más ítems; cada ítem representa un bloque
de estructura con su propia configuración L (paneles en el largo),
A (paneles en el ancho) y B (número de bloques iguales). El cálculo
de materiales a partir de esos valores se resuelve en otro paso;
aquí solo se modela el dato.
"""

import enum
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Enum as SAEnum,
    ForeignKey,
    Integer,
    Numeric,
    String,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


class EstadoCotizacion(str, enum.Enum):
    """Ciclo de vida de la propuesta (RF-16)."""

    COTIZADA = "cotizada"
    DESPACHADA = "despachada"
    RECIBIDA = "recibida"
    INSTALADA = "instalada"


class Cotizacion(Base):
    __tablename__ = "cotizaciones"
    __table_args__ = (
        # RF-16: la fecha de instalación existe si y solo si está instalada
        CheckConstraint(
            "(estado = 'instalada') = (instalada_at IS NOT NULL)",
            name="ck_cotizaciones_instalacion",
        ),
        CheckConstraint(
            "cancelada_at IS NULL OR estado <> 'instalada'",
            name="ck_cotizaciones_cancelacion",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    # Código de proforma (SQ-XXXX). Se asigna al emitir la cotización,
    # por eso es nullable mientras el registro está en borrador.
    numero_proforma: Mapped[str | None] = mapped_column(
        String(20),
        unique=True,
        index=True,
        nullable=True,
    )

    usuario_id: Mapped[int] = mapped_column(
        ForeignKey("usuarios.id"),
        nullable=False,
    )

    # Relación con los modelos compartidos
    # Nullable a propósito: permite cotizar a un cliente que todavía no
    # está en el catálogo (caso real: llamada rápida, se cotiza al vuelo).
    # Los campos snapshot de abajo se llenan igual, y la FK se asocia después.
    cliente_id: Mapped[int | None] = mapped_column(
        ForeignKey("clientes.id"),
        nullable=True,
        index=True,
    )

    proyecto_id: Mapped[int | None] = mapped_column(
        ForeignKey("proyectos.id"),
        nullable=True,
        index=True,
    )

    # Snapshot de los datos del cliente
    # Se conservan aunque exista `cliente_id`. Una proforma es un documento
    # comercial: si el cliente cambia de teléfono en marzo, la proforma
    # emitida en enero debe seguir mostrando el teléfono de enero.
    cliente_nombre: Mapped[str] = mapped_column(String(150), nullable=False)
    cliente_email: Mapped[str | None] = mapped_column(String(255), nullable=True)
    cliente_telefono: Mapped[str | None] = mapped_column(String(30), nullable=True)

    proyecto_nombre: Mapped[str | None] = mapped_column(String(150), nullable=True)

    # Desglose, congelado al momento de crear la cotización
    # Nullable: las cotizaciones creadas antes de que existiera este
    # snapshot no tienen cómo reconstruirlo retroactivamente (el precio
    # vigente de entonces ya no es el de ahora). Toda cotización nueva
    # los llena siempre (ver services/cotizacion.py).
    subtotal: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    iva_porcentaje: Mapped[Decimal | None] = mapped_column(Numeric(5, 2), nullable=True)
    iva_monto: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    total: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)

    # Tamaño de la planta cotizada
    # Solo cuando la cotización sale de un layout (RF-05): ahí se conoce
    # el panel. El tablero (RF-13) suma los kWp cotizados. Nullable: una
    # cotización al vuelo, con L/A/B escritos a mano, no sabe qué panel
    # se va a usar.
    potencia_kwp: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    total_paneles: Mapped[int | None] = mapped_column(nullable=True)

    # Condiciones de la proforma, editables por cotización (SQ-213)
    # Antes fijas en `settings` para todas las cotizaciones; ahora cada
    # una puede pisarlas al confirmarse (ver schemas.cotizacion.CondicionesProforma).
    # Nullable por lo mismo que el desglose de arriba: las cotizaciones de
    # antes de este campo no tienen cómo reconstruirlo retroactivamente.
    plazo_dias: Mapped[int | None] = mapped_column(Integer, nullable=True)
    validez_dias: Mapped[int | None] = mapped_column(Integer, nullable=True)
    garantia_anios: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # La forma de pago es una lista de tramos (nombre y porcentaje), no un
    # número fijo de campos: las proformas reales varían (Anticipo 40 /
    # Entrega 60 en unas; Anticipo 30 / tres entregas parciales de
    # 25/25/20 en otras). Ver TramoPagoCotizacion.
    #
    # Precio por Wp: calculado (subtotal ÷ potencia_wp), no editable: es
    # el número que el cliente compara contra el precio de referencia del
    # mercado, así que no debe escribirse a mano. Nulo si la cotización no
    # tiene potencia (una cotización al vuelo, sin layout).
    precio_wp: Mapped[Decimal | None] = mapped_column(Numeric(10, 4), nullable=True)

    # Se marca cuando se envía al cliente (correo o WhatsApp, desde la
    # pantalla). Mientras sea null, las condiciones y los materiales de la
    # cotización se pueden editar (ver services/cotizacion.py); en cuanto
    # se envía, queda fija porque el cliente ya la tiene en esa versión.
    enviada_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    estado: Mapped[EstadoCotizacion] = mapped_column(
        SAEnum(EstadoCotizacion, name="estado_cotizacion", values_callable=lambda e: [i.value for i in e]),
        default=EstadoCotizacion.COTIZADA,
        nullable=False,
    )

    # Cierre del ciclo (RF-16)
    # La instalación se registra a mano; despacho y recepción tienen sus
    # propias tablas (models/validacion.py) con su fecha y responsable.
    instalada_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    instalada_por_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id"), nullable=True)

    # Cancelada: el trabajo no sigue, pero la proforma queda en el historial.
    # `estado` conserva la etapa a la que llegó.
    cancelada_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelada_por_id: Mapped[int | None] = mapped_column(ForeignKey("usuarios.id"), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    items: Mapped[list["ItemCotizacion"]] = relationship(
        back_populates="cotizacion",
        cascade="all, delete-orphan",
        order_by="ItemCotizacion.id",
    )

    materiales: Mapped[list["MaterialCotizado"]] = relationship(
        back_populates="cotizacion",
        cascade="all, delete-orphan",
        order_by="MaterialCotizado.id",
    )

    pagos: Mapped[list["TramoPagoCotizacion"]] = relationship(
        back_populates="cotizacion",
        cascade="all, delete-orphan",
        order_by="TramoPagoCotizacion.orden",
    )

    cliente: Mapped["Cliente | None"] = relationship()  # noqa: F821
    proyecto: Mapped["Proyecto | None"] = relationship()  # noqa: F821
    usuario: Mapped["Usuario"] = relationship(foreign_keys=[usuario_id])  # noqa: F821
    instalada_por: Mapped["Usuario | None"] = relationship(foreign_keys=[instalada_por_id])  # noqa: F821
    cancelada_por: Mapped["Usuario | None"] = relationship(foreign_keys=[cancelada_por_id])  # noqa: F821

    # Validación de materiales (RF-14 y RF-15): uno o varios de cada uno
    despachos: Mapped[list["Despacho"]] = relationship(  # noqa: F821
        cascade="all, delete-orphan", order_by="Despacho.numero"
    )
    recepciones: Mapped[list["Recepcion"]] = relationship(  # noqa: F821
        cascade="all, delete-orphan", order_by="Recepcion.numero"
    )

    def __repr__(self) -> str:
        return f"<Cotizacion {self.id} {self.numero_proforma} ({self.estado.value})>"


class ItemCotizacion(Base):
    __tablename__ = "items_cotizacion"

    id: Mapped[int] = mapped_column(primary_key=True)

    cotizacion_id: Mapped[int] = mapped_column(
        ForeignKey("cotizaciones.id"),
        nullable=False,
    )

    descripcion: Mapped[str | None] = mapped_column(String(150), nullable=True)

    # L: paneles en el largo (número par), A: paneles en el ancho,
    # B: número de bloques iguales. Usados por el cálculo f(L,A,B).
    paneles_largo: Mapped[int] = mapped_column(Integer, nullable=False)
    paneles_ancho: Mapped[int] = mapped_column(Integer, nullable=False)
    bloques: Mapped[int] = mapped_column(Integer, nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )

    cotizacion: Mapped["Cotizacion"] = relationship(back_populates="items")

    def __repr__(self) -> str:
        return f"<ItemCotizacion {self.id} L={self.paneles_largo} A={self.paneles_ancho} B={self.bloques}>"


class MaterialCotizado(Base):
    """
    Cantidad y precio unitario de un material en una cotización, tal
    como salieron de calc-service al crearla. No es la cantidad del
    catálogo `Material` en general, sino la que correspondió a ESTA
    cotización. Es el total de cantidades_totales de calc-service
    (ya suma todos los ítems más los cargos fijos como LOG), no un
    desglose por ítem.

    `precio_unitario` es un snapshot: si `PrecioMaterial` cambia
    después, esta fila no se entera, a propósito.
    """

    __tablename__ = "materiales_cotizados"

    id: Mapped[int] = mapped_column(primary_key=True)

    cotizacion_id: Mapped[int] = mapped_column(
        ForeignKey("cotizaciones.id"),
        nullable=False,
        index=True,
    )

    material_id: Mapped[int] = mapped_column(
        ForeignKey("materiales.id"),
        nullable=False,
        index=True,
    )

    cantidad: Mapped[int] = mapped_column(Integer, nullable=False)

    # La cantidad que dio la fórmula (o el cargo fijo, como LOG) al emitir
    # la cotización, aparte de `cantidad`: así, si se corrige a mano (caso
    # de referencia: SOP_V_E en 349 en vez de los 348 calculados por el empaque
    # real), la pantalla puede seguir mostrando "349 (fórmula: 348)".
    # Nula cuando la línea se agregó a mano (`agregar_material`): ahí no
    # hay con qué compararla, y es la marca que usa `quitar_material` para
    # distinguir qué se puede quitar (lo agregado a mano) de qué no (lo
    # que vino de la fórmula, que solo se corrige, no se quita).
    cantidad_calculada: Mapped[int | None] = mapped_column(Integer, nullable=True)

    precio_unitario: Mapped[Decimal] = mapped_column(Numeric(10, 2), nullable=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    cotizacion: Mapped["Cotizacion"] = relationship(back_populates="materiales")
    material: Mapped["Material"] = relationship()  # noqa: F821

    def __repr__(self) -> str:
        return f"<MaterialCotizado cotizacion_id={self.cotizacion_id} material_id={self.material_id} cantidad={self.cantidad}>"


class TramoPagoCotizacion(Base):
    """
    Un tramo de la forma de pago (ej. "Anticipo", 40%). La lista completa
    de una cotización suma 100; se valida en schemas.cotizacion.CondicionesProforma,
    no aquí: el modelo solo guarda lo que ya se validó al confirmarse.
    """

    __tablename__ = "tramos_pago_cotizacion"

    id: Mapped[int] = mapped_column(primary_key=True)

    cotizacion_id: Mapped[int] = mapped_column(
        ForeignKey("cotizaciones.id"),
        nullable=False,
        index=True,
    )

    orden: Mapped[int] = mapped_column(Integer, nullable=False)
    nombre: Mapped[str] = mapped_column(String(100), nullable=False)
    porcentaje: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)

    cotizacion: Mapped["Cotizacion"] = relationship(back_populates="pagos")

    def __repr__(self) -> str:
        return f"<TramoPagoCotizacion {self.nombre} {self.porcentaje}%>"
