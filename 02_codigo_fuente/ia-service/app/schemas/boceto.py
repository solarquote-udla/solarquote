"""
Contrato del servicio de IA (RF-04).

Un bloque usa la notación de HEXtructure: L paneles en el largo (la
dirección de la pendiente, el lado mayor del panel), A paneles en el ancho
(a lo largo de la fila) y B bloques iguales.
"""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

Formato = Literal["pdf", "png", "jpg", "dxf", "dwg"]
Metodo = Literal["dxf", "pdf", "ia"]  # pdf: geometría del PDF, sin IA
Orientacion = Literal["vertical", "horizontal"]

# Mismo largo que bloques_boceto.etiqueta en la API principal (revisión del PR #44)
MAXIMO_ETIQUETA = 20


class BloqueDetectado(BaseModel):
    etiqueta: str | None = Field(default=None, description="Tipo o nombre del bloque en el boceto")
    paneles_largo: int = Field(ge=1, le=50, description="L: paneles en la dirección de la pendiente")
    paneles_ancho: int = Field(ge=1, le=500, description="A: paneles a lo largo de la fila")
    repeticiones: int = Field(ge=1, le=10_000, description="B: cuántos bloques iguales hay")
    orientacion: Orientacion = Field(description="vertical: las filas (A) corren de arriba a abajo en el plano")
    confianza: float | None = Field(default=None, ge=0, le=1, description="Solo en la lectura con IA")

    @field_validator("etiqueta", mode="before")
    @classmethod
    def _etiqueta_corta(cls, valor: object) -> str | None:
        """
        Una etiqueta larga no invalida la lectura: se recorta. Es solo el
        nombre del tipo y el Gerente puede cambiarlo en la confirmación;
        rechazarla descartaría todo el boceto por un rótulo.
        """
        if valor is None:
            return None
        texto = " ".join(str(valor).split())
        return texto[:MAXIMO_ETIQUETA].rstrip() or None


class BloqueDibujado(BaseModel):
    """
    Un bloque como está en el plano, para dibujarlo en la confirmación
    (revisión del 16 de diciembre: el navegador no muestra un DXF).
    """

    tipo: str = Field(description="Letra del tipo al que pertenece, la misma de bloques")
    paneles_largo: int
    paneles_ancho: int
    vertices: list[tuple[float, float]] = Field(min_length=4, max_length=4, description="Esquinas en metros, en el sistema del plano")


class BloqueEscalonado(BaseModel):
    """
    Un bloque escalonado (columnas de distinto largo) como una sola
    estructura (sesión con Santi del 24 de diciembre: las partes comparten
    soportes). calc-service lo usa para cotizarlo por línea de soporte en
    vez de sumar sus partes rectangulares.
    """

    lineas: list[int] = Field(description="Paneles de cada tramo seguido de cada línea de soporte (a lo ancho, A + 1 líneas)")
    columnas: list[int] = Field(description="Paneles de cada tramo seguido de cada columna (a lo largo de L)")
    partes: list[tuple[int, int]] = Field(description="(L, A) de las partes rectangulares en que se partió para la tabla")


class ResultadoInterpretacion(BaseModel):
    formato: Formato
    metodo: Metodo
    bloques: list[BloqueDetectado]
    advertencias: list[str] = Field(default_factory=list)
    # Solo en la lectura del DXF; vacío con IA y en el PDF, que ya se ven
    dibujo: list[BloqueDibujado] = Field(default_factory=list)
    # Solo con DXF y PDF de CAD, si hay bloques escalonados
    escalonados: list[BloqueEscalonado] = Field(default_factory=list)
