"""Esquemas del endpoint que calcula el total de una cotización (RF-06)."""

from decimal import Decimal

from pydantic import BaseModel, Field, PositiveInt, field_validator


# Misma razón que el backend (que duplica esta regla para devolver 422 en
# vez de un 502): sin tope, un L/A/B absurdo multiplica cada cantidad hasta
# desbordar columnas numéricas más adelante en el backend.
MAXIMO_PANELES_POR_LADO = 1_000
MAXIMO_BLOQUES = 10_000


class ItemEntrada(BaseModel):
    """Un bloque de estructura: L (paneles en el largo, par), A (paneles en el ancho), B (bloques)."""

    paneles_largo: int = Field(gt=0, le=MAXIMO_PANELES_POR_LADO, description="L: paneles en el largo (número par)")
    paneles_ancho: int = Field(gt=0, le=MAXIMO_PANELES_POR_LADO, description="A: paneles en el ancho")
    bloques: int = Field(gt=0, le=MAXIMO_BLOQUES, description="B: número de bloques iguales")

    @field_validator("paneles_largo")
    @classmethod
    def validar_largo_par(cls, valor: int) -> int:
        if valor % 2 != 0:
            raise ValueError("paneles_largo (L) debe ser un número par")
        return valor


class EscalonadoEntrada(BaseModel):
    """
    Un bloque escalonado leído del plano, que va como una sola estructura
    (ver `ajuste_escalonado`). Sus partes rectangulares ya vienen en `items`.
    """

    lineas: list[PositiveInt] = Field(min_length=1, max_length=20_000)
    columnas: list[PositiveInt] = Field(min_length=1, max_length=20_000)
    partes: list[tuple[PositiveInt, PositiveInt]] = Field(min_length=2, max_length=1_000)


class CalcularCotizacionEntrada(BaseModel):
    items: list[ItemEntrada] = Field(min_length=1)

    # Precio unitario vigente de cada material, por código (VAR1650, VAR1350, ...).
    # Lo resuelve el backend contra PrecioMaterial antes de llamar a este endpoint.
    precios: dict[str, Decimal]

    # Cantidad fija por código de material, a nivel de toda la cotización
    # (no por ítem ni escalada por L/A/B). Es el caso de LOG: el backend
    # decide la cantidad (hoy siempre 1) y este servicio solo la suma como
    # un material más, usando su precio vigente igual que los demás.
    cargos_fijos: dict[str, PositiveInt] = Field(default_factory=dict)

    # Bloques escalonados del boceto (sesión con Santi del 24 de diciembre):
    # se corrigen las cantidades de sus partes para cotizarlos por línea de soporte.
    escalonados: list[EscalonadoEntrada] = Field(default_factory=list, max_length=10_000)

    # Lo resuelve el backend (configurable, no hardcodeado acá): este
    # servicio no asume ninguna tasa por su cuenta.
    iva_porcentaje: Decimal = Field(ge=0, le=100)


class ItemCalculado(BaseModel):
    paneles_largo: int
    paneles_ancho: int
    bloques: int
    cantidades: dict[str, int]


class CalcularCotizacionSalida(BaseModel):
    items: list[ItemCalculado]
    cantidades_totales: dict[str, int]
    # Cuánto se sumó o restó a cada material por los bloques escalonados (ya incluido en cantidades_totales)
    ajuste_escalonados: dict[str, int] = Field(default_factory=dict)

    subtotal: Decimal

    iva_porcentaje: Decimal
    iva_monto: Decimal

    total: Decimal
