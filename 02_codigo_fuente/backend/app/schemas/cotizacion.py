"""
Schemas de cálculo de cotización (RF-06).

`ItemCalculoEntrada` y `ResultadoCalculoCotizacion` reflejan el contrato
de `POST /api/cotizacion/calcular` en calc-service: este servicio es
stateless, así que el backend valida la entrada y resuelve la salida
con los mismos nombres de campo, sin traducir nada de por medio.

`CotizacionCrear`/`CotizacionLeer` son del endpoint orquestador
(`POST /api/cotizaciones`): arma el cálculo anterior y lo persiste.

`CotizacionResumenLeer`/`CotizacionDetalleLeer`/`CotizacionesPaginaLeer`
son del historial (RF-10): leen lo que quedó persistido, no el resultado
de calc-service. Por eso `CotizacionDetalleLeer` no tiene la cantidad de
cada material POR ÍTEM (`ResultadoCalculoCotizacion.items[].cantidades`):
esa nunca se guardó, solo el total por material de toda la cotización
(ver `MaterialCotizado` en models/cotizacion.py).
"""

from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.models.cotizacion import EstadoCotizacion

# Mismo límite que MAXIMO_CANTIDAD en schemas/validacion.py: sin tope, un
# número fuera de rango de `Integer` (ej. escrito a mano por error) revienta
# el UPDATE/INSERT con un 500 en vez de un 422 (ver NumericValueOutOfRange).
MAXIMO_CANTIDAD_MATERIAL = 1_000_000


#  Sin tope, un L/A/B escrito a mano con un dígito de más multiplica la
# cantidad de cada material hasta reventar el INSERT (NumericValueOutOfRange
# en subtotal/iva_monto/total, Numeric(12,2)) con un 500 en vez de un 422.
# Generoso a propósito: ninguna planta real tiene un bloque de miles de
# paneles por lado, ni decenas de miles de bloques idénticos.
MAXIMO_PANELES_POR_LADO = 1_000
MAXIMO_BLOQUES = 10_000


class ItemCalculoEntrada(BaseModel):
    """Un bloque de estructura: L (paneles en el largo, par), A (paneles en el ancho), B (bloques)."""

    paneles_largo: int = Field(gt=0, le=MAXIMO_PANELES_POR_LADO, description="L: paneles en el largo (número par)")
    paneles_ancho: int = Field(gt=0, le=MAXIMO_PANELES_POR_LADO, description="A: paneles en el ancho")
    bloques: int = Field(gt=0, le=MAXIMO_BLOQUES, description="B: número de bloques iguales")

    @field_validator("paneles_largo")
    @classmethod
    def validar_largo_par(cls, valor: int) -> int:
        # Misma regla que ItemEntrada en calc-service: se valida acá
        # para devolver 422 en vez de un 502 por un rechazo corriente.
        if valor % 2 != 0:
            raise ValueError("paneles_largo (L) debe ser un número par")
        return valor


class ItemCalculado(BaseModel):
    paneles_largo: int
    paneles_ancho: int
    bloques: int
    cantidades: dict[str, int]


class ResultadoCalculoCotizacion(BaseModel):
    items: list[ItemCalculado]
    cantidades_totales: dict[str, int]
    # Ya incluido en cantidades_totales: lo que se corrigió por los bloques escalonados
    ajuste_escalonados: dict[str, int] = {}

    subtotal: Decimal

    iva_porcentaje: Decimal
    iva_monto: Decimal

    total: Decimal


# Máximos de las condiciones (revisión del 9 de diciembre: se aceptaba un
# plazo de 450 días). Iguales en el frontend (utils/condiciones.ts). La
# validez la fijó Santi el 15 de diciembre: 15 días lo normal, 30 como máximo.
PLAZO_MAXIMO_DIAS = 365
VALIDEZ_MAXIMA_DIAS = 30
GARANTIA_MAXIMA_ANIOS = 25


class TramoPago(BaseModel):
    """Un tramo de la forma de pago (ej. "Anticipo", 40%)."""

    nombre: str = Field(min_length=1, max_length=100)
    porcentaje: Decimal = Field(gt=0, le=100)


class CondicionesProforma(BaseModel):
    """
    Condiciones comerciales de la proforma, editables por cotización
    (antes fijas en `settings` para todas: acuerdo de la reunión con
    Santi, SQ-213). Lo que no se manda usa el valor de `settings` como
    antes (ver `services/cotizacion.py`).

    El precio por Wp no está acá: se calcula solo (subtotal ÷ potencia
    en Wp), no se edita: es el número que el cliente compara contra el
    precio de referencia del mercado.
    """

    plazo_dias: int | None = Field(default=None, ge=1, le=PLAZO_MAXIMO_DIAS)
    validez_dias: int | None = Field(default=None, ge=1, le=VALIDEZ_MAXIMA_DIAS)
    garantia_anios: int | None = Field(default=None, ge=1, le=GARANTIA_MAXIMA_ANIOS)
    logistica_monto: Decimal | None = Field(
        default=None,
        ge=0,
        description="Depende del lugar de entrega (Ibarra o en sitio); a veces es 0.",
    )
    pagos: list[TramoPago] | None = Field(
        default=None,
        min_length=1,
        description=(
            "Tramos de la forma de pago (nombre y porcentaje), deben sumar 100. Las proformas reales "
            "varían: unas usan Anticipo 40 / Entrega 60 y otras Anticipo 30 / tres entregas de 25/25/20."
        ),
    )

    @field_validator("pagos")
    @classmethod
    def validar_forma_de_pago(cls, pagos: list["TramoPago"] | None) -> list["TramoPago"] | None:
        if pagos is not None:
            suma = sum((tramo.porcentaje for tramo in pagos), start=Decimal("0"))
            if suma != 100:
                partes = " + ".join(f"{t.nombre} {t.porcentaje}" for t in pagos)
                raise ValueError(f"Los porcentajes de la forma de pago deben sumar 100 ({partes} = {suma})")
        return pagos


class CotizacionCondicionesEditar(BaseModel):
    """
    Corrige las condiciones de una cotización ya emitida, mientras no se
    haya enviado al cliente (ver `enviada_at` en models/cotizacion.py).

    A diferencia de `CondicionesProforma` (al confirmar, donde lo que no
    se manda usa el valor de `settings`), acá lo que no se manda queda
    igual: es una edición parcial, no una que vuelva a los valores por
    defecto. `logistica_monto`, si se manda, cambia el precio unitario
    de la línea LOG ya emitida (recalcula subtotal/IVA/total); si la
    cotización no tiene línea LOG, se rechaza (no hay dónde guardarlo).
    """

    plazo_dias: int | None = Field(default=None, ge=1, le=PLAZO_MAXIMO_DIAS)
    validez_dias: int | None = Field(default=None, ge=1, le=VALIDEZ_MAXIMA_DIAS)
    garantia_anios: int | None = Field(default=None, ge=1, le=GARANTIA_MAXIMA_ANIOS)
    logistica_monto: Decimal | None = Field(default=None, ge=0)
    pagos: list[TramoPago] | None = Field(default=None, min_length=1)

    @field_validator("pagos")
    @classmethod
    def validar_forma_de_pago(cls, pagos: list["TramoPago"] | None) -> list["TramoPago"] | None:
        if pagos is not None:
            suma = sum((tramo.porcentaje for tramo in pagos), start=Decimal("0"))
            if suma != 100:
                partes = " + ".join(f"{t.nombre} {t.porcentaje}" for t in pagos)
                raise ValueError(f"Los porcentajes de la forma de pago deben sumar 100 ({partes} = {suma})")
        return pagos


class MaterialCotizadoAgregar(BaseModel):
    """
    Agrega un material que calc-service no produjo (ej. un repuesto o un
    cargo puntual) a una cotización ya emitida, mientras no se haya
    enviado. Se cotiza a su precio vigente; 404 si el material no existe
    o no tiene precio vigente, 409 si ya está en la cotización. Para
    cambiar una cantidad ya puesta no es este endpoint.
    """

    material_id: int = Field(gt=0)
    cantidad: int = Field(gt=0, le=MAXIMO_CANTIDAD_MATERIAL)


class MaterialCotizadoCantidadEditar(BaseModel):
    """
    Corrige la cantidad de un material que ya está en la cotización (de la
    fórmula o agregado a mano), por ejemplo SOP_V_E en 349 en vez de los 348 que
    dio la fórmula, por el redondeo real del empaque (caso de referencia). No
    cambia `cantidad_calculada`: esa sigue siendo la de la fórmula, para
    poder mostrar "349 (fórmula: 348)".
    """

    cantidad: int = Field(gt=0, le=MAXIMO_CANTIDAD_MATERIAL)


# Tope del precio unitario escrito a mano: atrapa un dígito de más antes de
# que llegue a la base (precio_unitario es Numeric(10,2)). Ningún material
# de una estructura cuesta tanto por unidad.
PRECIO_UNITARIO_MAXIMO = Decimal("10000")


class MaterialCotizadoPrecioEditar(BaseModel):
    """
    Cambia el precio unitario de una línea ya puesta, para esta cotización
    nada más (revisión con Santi del 15 de diciembre: los precios del
    catálogo son la base y en cada proforma se ajustan). El catálogo no se
    toca. La logística no pasa por aquí: su monto se cambia en las
    condiciones.
    """

    precio_unitario: Decimal = Field(gt=0, le=PRECIO_UNITARIO_MAXIMO)

    @field_validator("precio_unitario")
    @classmethod
    def validar_centavos(cls, valor: Decimal) -> Decimal:
        if valor != valor.quantize(Decimal("0.01")):
            raise ValueError("El precio va con dos decimales como máximo.")
        return valor


class CotizacionCrear(BaseModel):
    # Nullable a propósito, igual que en el modelo: permite cotizar a un
    # cliente que todavía no está en el catálogo (RF-12). Si se manda
    # cliente_id, el snapshot (nombre, email, teléfono) se toma del
    # registro de Cliente y estos campos se ignoran: no tendría sentido
    # que el cliente #7 quede guardado con el nombre que alguien tipeó
    # en el formulario. Solo se usan cuando NO hay cliente_id.
    cliente_id: int | None = Field(default=None, gt=0)
    cliente_nombre: str | None = Field(default=None, min_length=1, max_length=150)
    cliente_email: EmailStr | None = None
    cliente_telefono: str | None = Field(default=None, max_length=30)

    proyecto_id: int | None = Field(default=None, gt=0)
    proyecto_nombre: str | None = Field(default=None, max_length=150)

    items: list[ItemCalculoEntrada] = Field(min_length=1)

    condiciones: CondicionesProforma | None = Field(
        default=None, description="Lo que no se manda usa el valor de settings, igual que antes"
    )

    @model_validator(mode="after")
    def validar_cliente(self) -> "CotizacionCrear":
        if self.cliente_id is None and not self.cliente_nombre:
            raise ValueError(
                "cliente_nombre es obligatorio si no se manda cliente_id "
                "(cotizar a un cliente que todavía no está en el catálogo)"
            )
        return self


class CotizacionLeer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    numero_proforma: str | None
    estado: EstadoCotizacion

    cliente_id: int | None
    cliente_nombre: str
    cliente_email: str | None
    cliente_telefono: str | None

    proyecto_id: int | None
    proyecto_nombre: str | None

    created_at: datetime
    updated_at: datetime

    # Resultado de calc-service en el momento de crear la cotización.
    # Igual que subtotal/iva_monto/total, que ya quedaron persistidos en
    # la Cotización: esto es la misma información, con el detalle por
    # ítem y por material que no amerita columnas propias.
    calculo: ResultadoCalculoCotizacion


# Historial (RF-10)


class CotizacionResumenLeer(BaseModel):
    """Una fila del listado: lo necesario para identificarla y filtrar."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    numero_proforma: str | None
    estado: EstadoCotizacion
    cancelada_at: datetime | None
    cliente_nombre: str
    proyecto_id: int | None
    proyecto_nombre: str | None
    total: Decimal | None
    created_at: datetime


class ItemCotizacionLeer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    paneles_largo: int
    paneles_ancho: int
    bloques: int


class MaterialCotizadoLeer(BaseModel):
    """Cantidad y precio del material TAL COMO SE EMITIÓ, no el catálogo actual."""

    material_id: int
    codigo: str
    nombre: str
    unidad: str
    cantidad: int
    # La cantidad que dio la fórmula (o el cargo fijo, como LOG), si `cantidad`
    # se corrigió después. Es nula si la línea se agregó a mano, no hay con
    # qué compararla. Ver MaterialCotizado en models/cotizacion.py.
    cantidad_calculada: int | None
    precio_unitario: Decimal


class TramoPagoLeer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    nombre: str
    porcentaje: Decimal


class CotizacionDetalleLeer(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    numero_proforma: str | None
    estado: EstadoCotizacion
    # null: todavía se puede editar (condiciones, materiales). Ver enviar_cotizacion().
    enviada_at: datetime | None
    cancelada_at: datetime | None

    cliente_id: int | None
    cliente_nombre: str
    cliente_email: str | None
    cliente_telefono: str | None

    proyecto_id: int | None
    proyecto_nombre: str | None

    subtotal: Decimal | None
    iva_porcentaje: Decimal | None
    iva_monto: Decimal | None
    total: Decimal | None

    # Condiciones de la proforma, editables por cotización (SQ-213).
    # Nullable/vacío: las cotizaciones de antes de este campo no lo tienen.
    plazo_dias: int | None
    validez_dias: int | None
    garantia_anios: int | None
    pagos: list[TramoPagoLeer]
    precio_wp: Decimal | None

    created_at: datetime
    updated_at: datetime

    items: list[ItemCotizacionLeer]
    materiales: list[MaterialCotizadoLeer]


class EnvioCorreoProforma(BaseModel):
    """Los dos campos son opcionales: sin ellos va al correo del cliente con el texto de siempre."""

    destinatario: EmailStr | None = None
    mensaje: str | None = Field(default=None, max_length=5000)


class EnlaceWhatsappLeer(BaseModel):
    """Lo que la pantalla necesita para abrir WhatsApp con el mensaje listo."""

    enlace: str
    vence: datetime
    mensaje: str
    # Solo dígitos, con el código de país; null si no se reconoce el país.
    telefono: str | None
    whatsapp_url: str
    cotizacion: CotizacionDetalleLeer


class CotizacionesPaginaLeer(BaseModel):
    resultados: list[CotizacionResumenLeer]
    total: int
    pagina: int
    por_pagina: int
    total_paginas: int
