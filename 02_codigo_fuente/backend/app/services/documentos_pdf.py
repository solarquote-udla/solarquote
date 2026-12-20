"""
Proforma en PDF, para enviarla al cliente por correo o por WhatsApp.

Es la misma hoja que el Word (ver `documentos.py`): mismo encabezado,
recuadros, franja, materiales, resumen, notas, forma de pago, vigencia,
datos bancarios, figura y firma, con los mismos textos y formatos. Por
eso toma de ahí todo lo que no es dibujo: si cambia un dato del Word,
cambia también en el PDF.

Se arma con fpdf2 y no convirtiendo el Word: así el backend no necesita
LibreOffice en Railway. Las fuentes estándar del PDF solo tienen los
caracteres de latin-1 (tildes, ñ, ° y Ø incluidos); los pocos que no
están, como la raya o las comillas tipográficas, se cambian por su
equivalente simple antes de escribir.
"""

from decimal import Decimal

from fpdf import FPDF
from fpdf.enums import XPos, YPos
from fpdf.fonts import FontFace

from app.core.config import settings
from app.models.cotizacion import Cotizacion
from app.services.documentos import (
    DURAZNO,
    FIGURA_ELEMENTOS,
    GRIS_BORDE,
    GRIS_TEXTO,
    LOGO,
    NARANJA,
    _codigo,
    _datos_cliente,
    _datos_oferente,
    _descripcion,
    _fecha_larga,
    _filas_totales_pagos,
    _franja,
    _linea_forma_de_pago,
    _materiales_en_orden,
    _moneda,
    _notas_proforma,
    _numero,
    _numero_proforma,
    _pagos,
    _pie,
    _pluralizar,
    _porcentaje,
    _potencia_panel_wp,
    _precio_wp,
    _subtotal_material,
    _unidad,
    _vigencia,
)

FUENTE = "Helvetica"
ANCHO_UTIL = 180  # A4 (210 mm) menos 15 mm de margen a cada lado
MARGEN = 15

REEMPLAZOS_LATIN1 = {
    "–": "-",
    "—": "-",
    "‘": "'",
    "’": "'",
    "“": '"',
    "”": '"',
    "•": "-",
    "…": "...",
    " ": " ",
}


def _latin1(texto: str) -> str:
    """El texto con los caracteres que las fuentes estándar del PDF sí tienen."""
    for original, reemplazo in REEMPLAZOS_LATIN1.items():
        texto = texto.replace(original, reemplazo)
    return texto.encode("latin-1", errors="replace").decode("latin-1")


def _rgb(color: str) -> tuple[int, int, int]:
    return int(color[0:2], 16), int(color[2:4], 16), int(color[4:6], 16)


class _Proforma(FPDF):
    def __init__(self, pie: str) -> None:
        super().__init__(orientation="P", unit="mm", format="A4")
        self._texto_pie = pie
        self.set_margins(MARGEN, 12, MARGEN)
        self.set_auto_page_break(auto=True, margin=15)

    def footer(self) -> None:
        if not self._texto_pie:
            return
        self.set_y(-12)
        self.estilo(8, color=GRIS_TEXTO)
        self.cell(0, 5, _latin1(self._texto_pie), align="C")

    def estilo(self, tamano: float, *, negrita: bool = False, cursiva: bool = False, color: str = "000000") -> None:
        self.set_font(FUENTE, style=("B" if negrita else "") + ("I" if cursiva else ""), size=tamano)
        self.set_text_color(*_rgb(color))

    def linea(self, texto: str, tamano: float = 9, *, ancho: float = 0, alineacion: str = "L", alto: float | None = None, **estilo) -> None:
        """Un párrafo con un solo estilo; parte la línea si no entra en `ancho`."""
        self.estilo(tamano, **estilo)
        x = self.get_x()
        self.multi_cell(
            ancho or self.w - self.r_margin - x,
            alto or tamano * 0.45,
            _latin1(texto),
            align=alineacion,
            new_x=XPos.LEFT,
            new_y=YPos.NEXT,
        )
        self.set_x(x)

    def titulo_seccion(self, texto: str) -> None:
        self.ln(3)
        self.linea(texto, 10, negrita=True, color=NARANJA)


def _encabezado(pdf: _Proforma, cotizacion: Cotizacion) -> None:
    arriba = pdf.get_y()
    pdf.image(str(LOGO), x=MARGEN, y=arriba, w=60)
    pdf.set_xy(MARGEN + 90, arriba)
    pdf.linea("PROFORMA", 11, ancho=90, alineacion="R", negrita=True, color=NARANJA)
    pdf.linea(_numero_proforma(cotizacion), 14, ancho=90, alineacion="R", negrita=True)
    pdf.linea(_fecha_larga(cotizacion), 9, ancho=90, alineacion="R", color=GRIS_TEXTO)
    pdf.set_xy(MARGEN, max(pdf.get_y(), arriba + 18) + 3)


def _recuadros(pdf: _Proforma, cotizacion: Cotizacion) -> None:
    """Oferente a la izquierda y cliente a la derecha, del mismo ancho y con el mismo borde."""
    arriba = pdf.get_y()
    ancho = ANCHO_UTIL / 2
    finales = []
    for columna, (titulo, datos) in enumerate(
        (("DATOS DEL OFERENTE", _datos_oferente()), ("CLIENTE / DIRECCIÓN", _datos_cliente(cotizacion)))
    ):
        x = MARGEN + columna * ancho
        pdf.set_xy(x + 2, arriba + 2)
        pdf.linea(titulo, 8, ancho=ancho - 4, negrita=True, color=NARANJA)
        for etiqueta, valor in datos:
            pdf.linea(f"{etiqueta}: {valor}" if etiqueta else valor, 8.5, ancho=ancho - 4, negrita=not etiqueta)
        finales.append(pdf.get_y())
    abajo = max(*finales, arriba + 24) + 2
    pdf.set_draw_color(*_rgb(GRIS_BORDE))
    pdf.set_line_width(0.2)
    for columna in range(2):
        pdf.rect(MARGEN + columna * ancho, arriba, ancho, abajo - arriba)
    pdf.set_xy(MARGEN, abajo + 4)


def _concepto_y_franja(pdf: _Proforma, cotizacion: Cotizacion, pagos) -> None:
    pdf.linea(settings.PROFORMA_CONCEPTO.upper(), 11, negrita=True)
    wp = _potencia_panel_wp(cotizacion)
    if wp is not None:
        pdf.linea(f"PANEL: {wp} Wp", 8.5, color=GRIS_TEXTO)
    pdf.ln(2)

    ancho = ANCHO_UTIL / 4
    arriba = pdf.get_y()
    pdf.set_fill_color(*_rgb(DURAZNO))
    pdf.rect(MARGEN, arriba, ANCHO_UTIL, 11, style="F")
    for columna, (etiqueta, valor) in enumerate(_franja(cotizacion)):
        pdf.set_xy(MARGEN + columna * ancho + 2, arriba + 1)
        pdf.linea(etiqueta, 7, ancho=ancho - 4, negrita=True, color=NARANJA)
        pdf.linea(valor, 9, ancho=ancho - 4, negrita=True)
    pdf.set_xy(MARGEN, arriba + 13)

    if pagos:
        pdf.linea(f"FORMA DE PAGO: {_linea_forma_de_pago(pagos)}", 8, color=GRIS_TEXTO)
        pdf.ln(2)


def _materiales(pdf: _Proforma, cotizacion: Cotizacion) -> None:
    pdf.estilo(7.5)
    pdf.set_draw_color(*_rgb("D9D9D9"))
    encabezado = FontFace(emphasis="BOLD", color=_rgb("FFFFFF"), fill_color=_rgb(NARANJA), size_pt=8.5)
    with pdf.table(
        col_widths=(17, 18, 9, 94, 18, 24),
        width=ANCHO_UTIL,
        text_align=("CENTER", "RIGHT", "CENTER", "LEFT", "RIGHT", "RIGHT"),
        headings_style=encabezado,
        line_height=3.6,
        padding=1,
    ) as tabla:
        fila = tabla.row()
        for titulo in ("Código", "Cantidad", "Uni", "Descripción", "P. Unit.", "Total"):
            fila.cell(_latin1(titulo), align="CENTER")
        for material in _materiales_en_orden(cotizacion):
            fila = tabla.row()
            for texto in (
                _codigo(material),
                _numero(Decimal(material.cantidad)),
                _unidad(material),
                _descripcion(material),
                _moneda(material.precio_unitario),
                _moneda(_subtotal_material(material)),
            ):
                fila.cell(_latin1(texto))
    pdf.ln(4)


def _notas_y_resumen(pdf: _Proforma, cotizacion: Cotizacion) -> None:
    """Notas a la izquierda y el resumen sobre fondo durazno a la derecha, como en el Word."""
    ancho_notas, ancho_resumen = 108, 68
    x_resumen = MARGEN + ANCHO_UTIL - ancho_resumen
    if pdf.will_page_break(40):
        pdf.add_page()
    arriba = pdf.get_y()

    pdf.linea("NOTAS", 9, ancho=ancho_notas, negrita=True, color=NARANJA)
    for nota in _notas_proforma(cotizacion):
        pdf.linea(nota, 7.5, ancho=ancho_notas, color=GRIS_TEXTO)
    final_notas = pdf.get_y()

    iva = f"IVA {_porcentaje(cotizacion.iva_porcentaje)}" if cotizacion.iva_porcentaje is not None else "IVA"
    filas = [("SUBTOTAL", cotizacion.subtotal), (iva, cotizacion.iva_monto), ("TOTAL", cotizacion.total)]
    alto_resumen = 8 + 5 * len(filas) + (8 if cotizacion.precio_wp is not None else 0)
    pdf.set_fill_color(*_rgb(DURAZNO))
    pdf.rect(x_resumen, arriba, ancho_resumen, alto_resumen, style="F")
    pdf.set_xy(x_resumen + 2, arriba + 1)
    pdf.linea("RESUMEN", 9, ancho=ancho_resumen - 4, negrita=True, color=NARANJA)
    for etiqueta, monto in filas:
        pdf.linea(f"{etiqueta}: {_moneda(monto)}", 9, ancho=ancho_resumen - 4, alto=5, alineacion="R", negrita=etiqueta == "TOTAL")
    if cotizacion.precio_wp is not None:
        pdf.set_xy(x_resumen + 2, pdf.get_y() + 1)
        pdf.linea(f"PRECIO: {_precio_wp(cotizacion.precio_wp)} USD/Wp", 11, ancho=ancho_resumen - 4, alineacion="C", negrita=True)

    pdf.set_xy(MARGEN, max(final_notas, arriba + alto_resumen) + 2)


def _forma_de_pago(pdf: _Proforma, cotizacion: Cotizacion, pagos) -> None:
    pdf.titulo_seccion("FORMA DE PAGO")
    pdf.estilo(8)
    estilo_durazno = FontFace(emphasis="BOLD", fill_color=_rgb(DURAZNO))
    with pdf.table(
        col_widths=(30, 90, 40),
        width=160,
        align="LEFT",
        text_align="CENTER",
        borders_layout="NONE",
        headings_style=estilo_durazno,
        line_height=4.5,
    ) as tabla:
        fila = tabla.row()
        for titulo in ("Porcentaje", "Etapa", "Valor"):
            fila.cell(titulo)
        for etiqueta, porcentaje, monto in pagos:
            fila = tabla.row()
            for texto in (_porcentaje(porcentaje), etiqueta, _moneda(monto)):
                fila.cell(_latin1(texto))
        if pagos:
            for valores in _filas_totales_pagos(cotizacion):
                fila = tabla.row(style=estilo_durazno)
                for texto in valores:
                    fila.cell(_latin1(texto))
    pdf.ln(3)
    pdf.linea(_vigencia(cotizacion), 9, negrita=True)


def _datos_bancarios(pdf: _Proforma) -> None:
    if not settings.HEXTRUCTURE_BANCO:
        return
    pdf.titulo_seccion("DATOS BANCARIOS")
    for etiqueta, valor in (
        ("Banco", settings.HEXTRUCTURE_BANCO),
        ("Tipo de cuenta", settings.HEXTRUCTURE_BANCO_TIPO_CUENTA),
        ("Número de cuenta", settings.HEXTRUCTURE_BANCO_NUMERO_CUENTA),
        ("Titular", settings.HEXTRUCTURE_BANCO_TITULAR),
    ):
        if valor:
            pdf.linea(f"{etiqueta}: {valor}", 8.5)


def _figura_y_firma(pdf: _Proforma, cotizacion: Cotizacion) -> None:
    if pdf.will_page_break(75):
        pdf.add_page()
    pdf.titulo_seccion("FIG. REFERENCIAL ELEMENTOS")
    pdf.image(str(FIGURA_ELEMENTOS), x=MARGEN, w=160)
    for item in cotizacion.items:
        pdf.linea(
            f"L={item.paneles_largo} ; A={item.paneles_ancho} : {_pluralizar(item.bloques, 'BLOQUE', 'BLOQUES')}",
            8,
            negrita=True,
            color=NARANJA,
        )

    if settings.HEXTRUCTURE_REPRESENTANTE:
        if pdf.will_page_break(25):
            pdf.add_page()
        pdf.ln(6)
        pdf.linea("Atentamente:", 9)
        pdf.linea(settings.HEXTRUCTURE_REPRESENTANTE, 9, cursiva=True)
        if settings.HEXTRUCTURE_CARGO_REPRESENTANTE:
            pdf.linea(settings.HEXTRUCTURE_CARGO_REPRESENTANTE.upper(), 9)
        if settings.HEXTRUCTURE_RAZON_SOCIAL:
            pdf.linea(settings.HEXTRUCTURE_RAZON_SOCIAL.upper(), 9, negrita=True)


def generar_pdf(cotizacion: Cotizacion) -> bytes:
    pdf = _Proforma(_pie())
    pdf.set_title(_latin1(f"Proforma {cotizacion.numero_proforma or cotizacion.id}"))
    pdf.set_author(_latin1(settings.HEXTRUCTURE_RAZON_SOCIAL or "HEXtructure"))
    pdf.add_page()
    pagos = _pagos(cotizacion)

    _encabezado(pdf, cotizacion)
    _recuadros(pdf, cotizacion)
    _concepto_y_franja(pdf, cotizacion, pagos)
    _materiales(pdf, cotizacion)
    _notas_y_resumen(pdf, cotizacion)
    _forma_de_pago(pdf, cotizacion, pagos)
    _datos_bancarios(pdf)
    _figura_y_firma(pdf, cotizacion)

    return bytes(pdf.output())
