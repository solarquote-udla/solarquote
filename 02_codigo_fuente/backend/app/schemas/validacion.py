"""Esquemas de la validación de materiales (RF-14, RF-15 y RF-16)."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.models.cotizacion import EstadoCotizacion

EstadoItemRecepcion = Literal["ok", "diferencia", "pendiente"]

# Fotos por envío: un lote se fotografía por partes, no hace falta más
MAXIMO_FOTOS = 6
MAXIMO_CANTIDAD = 1_000_000


def _texto_obligatorio(valor: str) -> str:
    valor = valor.strip()
    if not valor:
        raise ValueError("Este campo es obligatorio.")
    return valor


def _texto_opcional(valor: str | None) -> str | None:
    if valor is None:
        return None
    return valor.strip() or None


# Entrada


class ItemDespachoEntrada(BaseModel):
    material_id: int
    cantidad_despachada: int = Field(ge=0, le=MAXIMO_CANTIDAD)
    # Lo que contó la IA en las fotos de este material, si se usó
    conteo_ia: int | None = Field(default=None, ge=0, le=MAXIMO_CANTIDAD)


class FotoDespachoEntrada(BaseModel):
    """Datos de cada foto enviada, en el mismo orden que los archivos."""

    material_id: int
    conteo_ia: int | None = Field(default=None, ge=0, le=MAXIMO_CANTIDAD)


class DespachoCrear(BaseModel):
    """
    El encargado de empaque y calidad no se envía: es el usuario conectado.
    Si no se indica el destino, es la dirección del proyecto. Los ítems son
    los materiales que todavía faltan por enviar; los que no salen en este
    despacho van con cero.
    """

    # El que sigue según la pantalla: si ya se registró, la confirmación está repetida
    numero: int = Field(default=1, ge=1)
    destino: str | None = Field(default=None, max_length=200)
    justificacion: str | None = Field(default=None, max_length=2000)
    items: list[ItemDespachoEntrada] = Field(min_length=1, max_length=100)
    fotos: list[FotoDespachoEntrada] = Field(default_factory=list, max_length=MAXIMO_FOTOS)

    _opcional = field_validator("destino", "justificacion")(_texto_opcional)


class ItemRecepcionEntrada(BaseModel):
    """Solo la cantidad: si el material queda OK o pendiente lo decide el sistema (Santiago, 30/12)."""

    material_id: int
    # Nula: no se revisó o no llegó en esta entrega
    cantidad_recibida: int | None = Field(default=None, ge=0, le=MAXIMO_CANTIDAD)
    observacion: str | None = Field(default=None, max_length=500)

    _opcional = field_validator("observacion")(_texto_opcional)


class RecepcionCrear(BaseModel):
    """Los ítems son los materiales que venían en camino: despachados y todavía sin recibir."""

    # La que sigue según la pantalla: si ya se registró, la confirmación está repetida
    numero: int = Field(default=1, ge=1)
    recibido_por: str = Field(max_length=120)
    observaciones: str | None = Field(default=None, max_length=2000)
    items: list[ItemRecepcionEntrada] = Field(min_length=1, max_length=100)

    _obligatorio = field_validator("recibido_por")(_texto_obligatorio)
    _opcional = field_validator("observaciones")(_texto_opcional)


# Salida


class MaterialAValidarLeer(BaseModel):
    """Un material de la cotización, con la cantidad que se cotizó."""

    material_id: int
    codigo: str
    nombre: str
    unidad: str
    cantidad: int
    se_despacha: bool = Field(description="Sale de planta (todo menos la logística)")
    se_cuenta: bool = Field(description="La IA lo cuenta en las fotos (las varillas)")
    se_recibe: bool = Field(description="Se revisa en la recepción (todo menos la logística)")
    despachada: int = Field(description="Suma de todos los despachos")
    falta_despachar: int = Field(description="Cotizada − despachada, sin bajar de cero")
    recibida: int = Field(description="Suma de todas las recepciones")
    por_recibir: int = Field(description="Despachada − recibida, sin bajar de cero")
    completo: bool = Field(description="Se recibió todo: ni falta despachar ni falta recibir")


class FotoLeer(BaseModel):
    id: int
    nombre_archivo: str
    material_id: int | None
    conteo_ia: int | None


class ItemDespachoLeer(BaseModel):
    material_id: int
    codigo: str
    nombre: str
    cantidad_cotizada: int
    cantidad_previa: int = Field(description="Lo que ya había salido en los despachos anteriores")
    cantidad_despachada: int
    conteo_ia: int | None
    diferencia: int = Field(description="Lo enviado hasta este despacho − cotizada")


class DespachoLeer(BaseModel):
    numero: int
    encargado: str = Field(description="Encargado de empaque y calidad: el usuario que registró el despacho")
    destino: str
    justificacion: str | None
    registrado_por: str
    created_at: datetime
    items: list[ItemDespachoLeer]
    fotos: list[FotoLeer]
    con_diferencias: bool


class ItemRecepcionLeer(BaseModel):
    material_id: int
    codigo: str
    nombre: str
    cantidad_esperada: int
    cantidad_recibida: int | None
    estado: EstadoItemRecepcion
    observacion: str | None
    diferencia: int | None = Field(description="Recibida − esperada; nula si no se revisó")


class RecepcionLeer(BaseModel):
    numero: int
    recibido_por: str
    observaciones: str | None
    registrado_por: str
    created_at: datetime
    items: list[ItemRecepcionLeer]
    guia: FotoLeer | None = Field(description="Foto de la guía de remisión firmada por el comprador")
    fotos: list[FotoLeer]
    revisados: int
    diferencias: int
    pendientes: int


class EventoEstadoLeer(BaseModel):
    """Un punto de la línea de tiempo de la propuesta (RF-16)."""

    estado: EstadoCotizacion
    alcanzado: bool
    fecha: datetime | None
    responsable: str | None


class ValidacionLeer(BaseModel):
    """Todo lo de una cotización que interesa al despacho, la recepción y el seguimiento."""

    cotizacion_id: int
    numero_proforma: str | None
    cliente_nombre: str
    proyecto_nombre: str | None
    estado: EstadoCotizacion
    cancelada_at: datetime | None
    created_at: datetime
    materiales: list[MaterialAValidarLeer]
    despachos: list[DespachoLeer]
    recepciones: list[RecepcionLeer]
    linea_tiempo: list[EventoEstadoLeer]
    destino_sugerido: str | None = Field(description="Dirección del proyecto, para el destino del despacho")


class CotizacionAValidarLeer(BaseModel):
    """Fila de la lista de cotizaciones por despachar o por recibir."""

    cotizacion_id: int
    numero_proforma: str | None
    cliente_nombre: str
    proyecto_nombre: str | None
    estado: EstadoCotizacion
    created_at: datetime
    fecha_despacho: datetime | None = Field(description="La del último despacho")
    falta_despachar: bool = Field(description="Ya se despachó una parte y queda material por enviar")


class ConteoVarillasLeer(BaseModel):
    """Lo que contó la IA en una foto. Es una estimación: el operario la corrige."""

    cantidad: int
    confianza: float
    advertencias: list[str]
    foto_repetida: str | None = Field(default=None, description="Aviso si la foto ya se usó en otro despacho o recepción")

