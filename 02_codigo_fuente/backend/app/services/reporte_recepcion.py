"""
Reporte de recepción en PDF (RF-15).

Lo cotizado, lo despachado y lo recibido de cada material, con OK o
pendiente, las observaciones, las fotos de evidencia y la foto de la
guía de remisión firmada por el comprador, que es la firma de la
recepción (CC-17: HEXtructure no va a la obra). Si el material llegó en
varias entregas, el reporte las junta y lleva la guía de cada una. Se genera con lo que ya está guardado; no cambia nada.

fpdf2 con las fuentes estándar solo escribe latin-1: los caracteres de
fuera (rayas largas, comillas tipográficas) se cambian antes de escribir.
"""

import io
from datetime import datetime

from fpdf import FPDF
from PIL import Image, ImageOps

from app.core.config import settings
from app.core.fechas import ZONA_ECUADOR
from app.models.cotizacion import Cotizacion
from app.models.validacion import FotoValidacion
from app.schemas.validacion import MaterialAValidarLeer
from app.services.documentos import LOGO
from app.services.validacion import materiales_validados

NARANJA = (245, 126, 0)
DURAZNO = (255, 242, 231)
GRIS_TEXTO = (89, 89, 89)
GRIS_LINEA = (191, 191, 191)
LADO_MAXIMO_PX = 2000

REEMPLAZOS = str.maketrans({"–": "-", "—": "-", "“": '"', "”": '"', "‘": "'", "’": "'", "…": "...", "•": "-"})

# Columnas de la tabla: título, ancho en mm, alineación
COLUMNAS = (
    ("Código", 22, "C"),
    ("Material", 40, "L"),
    ("Cotizado", 19, "R"),
    ("Despachado", 21, "R"),
    ("Recibido", 19, "R"),
    ("Estado", 21, "C"),
    ("Observación", 38, "L"),
)


def _texto(valor) -> str:
    texto = "" if valor is None else str(valor)
    return texto.translate(REEMPLAZOS).encode("latin-1", "replace").decode("latin-1")


def _fecha(fecha: datetime | None) -> str:
    if fecha is None:
        return "-"
    return fecha.astimezone(ZONA_ECUADOR).strftime("%d/%m/%Y %H:%M")


def _cantidad(valor: int) -> str:
    return f"{valor:,}".replace(",", ".")


def nombre_archivo(cotizacion: Cotizacion) -> str:
    base = cotizacion.numero_proforma or f"cotizacion-{cotizacion.id}"
    return f"Recepción {base}.pdf"


def _es_guia(foto: FotoValidacion) -> bool:
    return foto.tipo == "guia"


class _Reporte(FPDF):
    def footer(self) -> None:
        self.set_y(-12)
        self.set_font("Helvetica", size=7)
        self.set_text_color(*GRIS_TEXTO)
        pie = settings.HEXTRUCTURE_RAZON_SOCIAL or "HEXtructure"
        self.cell(0, 5, _texto(f"{pie} - Reporte de recepción - página {self.page_no()} de {{nb}}"), align="C")


def _titulo(pdf: FPDF, texto: str) -> None:
    pdf.ln(3)
    pdf.set_font("Helvetica", "B", 9)
    pdf.set_text_color(*NARANJA)
    pdf.cell(0, 6, _texto(texto), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)


def _dato(pdf: FPDF, etiqueta: str, valor: str) -> None:
    pdf.set_font("Helvetica", "B", 8.5)
    pdf.cell(38, 5, _texto(etiqueta))
    pdf.set_font("Helvetica", size=8.5)
    pdf.multi_cell(0, 5, _texto(valor), new_x="LMARGIN", new_y="NEXT")


def _preparar(contenido: bytes) -> Image.Image:
    """Endereza la foto según el EXIF del celular y la achica: fpdf no lee la orientación."""
    with Image.open(io.BytesIO(contenido)) as original:
        imagen = ImageOps.exif_transpose(original).convert("RGB")
    imagen.thumbnail((LADO_MAXIMO_PX, LADO_MAXIMO_PX))
    return imagen


def _imagen(pdf: FPDF, contenido: bytes, x: float, y: float, ancho_max: float, alto_max: float) -> tuple[float, float]:
    """Pone la imagen dentro de la caja sin deformarla y devuelve el tamaño que ocupó."""
    imagen = _preparar(contenido)
    ancho_px, alto_px = imagen.size
    escala = min(ancho_max / ancho_px, alto_max / alto_px)
    ancho, alto = ancho_px * escala, alto_px * escala
    jpeg = io.BytesIO()
    imagen.save(jpeg, format="JPEG", quality=85)
    jpeg.seek(0)
    pdf.image(jpeg, x=x, y=y, w=ancho, h=alto)
    return ancho, alto


def _observaciones_por_material(cotizacion: Cotizacion) -> dict[int, str]:
    """Lo que se anotó de cada material; si hubo varias entregas, dice en cuál."""
    varias = len(cotizacion.recepciones) > 1
    notas: dict[int, list[str]] = {}
    for recepcion in cotizacion.recepciones:
        for item in recepcion.items:
            if item.observacion:
                nota = f"Recepción {recepcion.numero}: {item.observacion}" if varias else item.observacion
                notas.setdefault(item.material_id, []).append(nota)
    return {material_id: " ".join(textos) for material_id, textos in notas.items()}


def _tabla(pdf: FPDF, materiales: list[MaterialAValidarLeer], observaciones: dict[int, str]) -> None:
    pdf.set_font("Helvetica", "B", 8)
    pdf.set_fill_color(*NARANJA)
    pdf.set_text_color(255, 255, 255)
    for titulo, ancho, _ in COLUMNAS:
        pdf.cell(ancho, 6, _texto(titulo), border=0, align="C", fill=True)
    pdf.ln()
    pdf.set_text_color(0, 0, 0)
    pdf.set_draw_color(*GRIS_LINEA)
    for material in materiales:
        valores = (
            material.codigo,
            material.nombre,
            _cantidad(material.cantidad),
            _cantidad(material.despachada),
            _cantidad(material.recibida),
            "OK" if material.completo else "Pendiente",
            observaciones.get(material.material_id, ""),
        )
        pdf.set_font("Helvetica", "" if material.completo else "B", 7.5)
        if not material.completo:
            pdf.set_fill_color(*DURAZNO)
        filas = max(
            len(pdf.multi_cell(ancho, 4.5, _texto(valor), dry_run=True, output="LINES"))
            for (_, ancho, _), valor in zip(COLUMNAS, valores)
        )
        alto = 4.5 * filas
        if pdf.get_y() + alto > pdf.page_break_trigger:
            pdf.add_page()
        x, y = pdf.get_x(), pdf.get_y()
        for (_, ancho, alineacion), valor in zip(COLUMNAS, valores):
            pdf.set_xy(x, y)
            pdf.multi_cell(ancho, 4.5, _texto(valor), align=alineacion, fill=not material.completo, max_line_height=4.5)
            x += ancho
        pdf.set_xy(pdf.l_margin, y + alto)
        pdf.line(pdf.l_margin, y + alto, pdf.w - pdf.r_margin, y + alto)


def _fotos(pdf: FPDF, fotos: list[FotoValidacion]) -> None:
    _titulo(pdf, "FOTOS DE LA RECEPCIÓN")
    ancho_caja, alto_caja, separacion = 88, 66, 4
    for i, foto in enumerate(fotos):
        columna = i % 2
        if columna == 0:
            if pdf.get_y() + alto_caja + 6 > pdf.page_break_trigger:
                pdf.add_page()
            y = pdf.get_y()
        x = pdf.l_margin + columna * (ancho_caja + separacion)
        _, alto = _imagen(pdf, foto.contenido, x, y, ancho_caja, alto_caja)
        pdf.set_xy(x, y + alto + 1)
        pdf.set_font("Helvetica", size=7)
        pdf.set_text_color(*GRIS_TEXTO)
        pdf.cell(ancho_caja, 4, _texto(foto.nombre_archivo))
        pdf.set_text_color(0, 0, 0)
        if columna == 1 or i == len(fotos) - 1:
            pdf.set_xy(pdf.l_margin, y + alto_caja + 6)


def _guia(pdf: FPDF, guia: FotoValidacion | None) -> None:
    """La guía va en una página propia, del ancho de la hoja, para que se lea la firma."""
    pdf.add_page()
    _titulo(pdf, "GUÍA DE REMISIÓN FIRMADA")
    pdf.set_font("Helvetica", size=8.5)
    if guia is None:
        pdf.cell(0, 5, _texto("Esta recepción se registró sin la foto de la guía."), new_x="LMARGIN", new_y="NEXT")
        return
    ancho = pdf.w - pdf.l_margin - pdf.r_margin
    alto_max = pdf.page_break_trigger - pdf.get_y() - 8
    y = pdf.get_y() + 1
    _, alto = _imagen(pdf, guia.contenido, pdf.l_margin, y, ancho, alto_max)
    pdf.set_xy(pdf.l_margin, y + alto + 1)
    pdf.set_font("Helvetica", size=7)
    pdf.set_text_color(*GRIS_TEXTO)
    pdf.cell(0, 4, _texto(guia.nombre_archivo), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0, 0, 0)


def generar_pdf(cotizacion: Cotizacion) -> bytes:
    """`cotizacion` debe venir con las recepciones y los despachos cargados (validacion.obtener)."""
    recepciones = cotizacion.recepciones
    fotos = [f for r in recepciones for f in r.fotos if not _es_guia(f)]
    materiales = [m for m in materiales_validados(cotizacion) if m.se_recibe]

    pdf = _Reporte(format="A4")
    pdf.set_margins(15, 15, 15)
    pdf.set_auto_page_break(True, margin=18)
    pdf.alias_nb_pages()
    pdf.set_title(_texto(nombre_archivo(cotizacion)))
    pdf.add_page()

    pdf.set_fill_color(*NARANJA)
    pdf.rect(pdf.l_margin, 10, pdf.w - pdf.l_margin - pdf.r_margin, 1.2, style="F")
    pdf.image(str(LOGO), x=pdf.l_margin, y=14, w=55)
    pdf.set_xy(pdf.w - pdf.r_margin - 80, 14)
    pdf.set_font("Helvetica", "B", 11)
    pdf.set_text_color(*NARANJA)
    pdf.cell(80, 6, _texto("REPORTE DE RECEPCIÓN"), align="R", new_x="LEFT", new_y="NEXT")
    pdf.set_font("Helvetica", "B", 13)
    pdf.set_text_color(0, 0, 0)
    pdf.cell(80, 7, _texto(cotizacion.numero_proforma or f"Cotización {cotizacion.id}"), align="R", new_x="LEFT", new_y="NEXT")
    pdf.set_font("Helvetica", size=9)
    pdf.set_text_color(*GRIS_TEXTO)
    pdf.cell(80, 5, _texto(_fecha(recepciones[-1].created_at)), align="R")
    pdf.set_text_color(0, 0, 0)
    pdf.set_y(34)

    _titulo(pdf, "DATOS DE LA ENTREGA")
    _dato(pdf, "Cliente", cotizacion.cliente_nombre)
    if cotizacion.proyecto_nombre:
        _dato(pdf, "Proyecto", cotizacion.proyecto_nombre)
    for despacho in cotizacion.despachos:
        _dato(pdf, "Destino", despacho.destino)
        _dato(pdf, "Despachado", _fecha(despacho.created_at))
        _dato(pdf, "Empaque y calidad", despacho.encargado)
    for recepcion in recepciones:
        _dato(pdf, "Recibido", f"{_fecha(recepcion.created_at)} por {recepcion.recibido_por}")
        _dato(pdf, "Registró", recepcion.usuario.nombre)

    pendientes = sum(1 for m in materiales if not m.completo)
    _titulo(pdf, "MATERIALES")
    pdf.set_font("Helvetica", size=8.5)
    resumen = f"{len(materiales) - pendientes} de {len(materiales)} materiales completos"
    if pendientes:
        resumen += f", {pendientes} {'pendiente' if pendientes == 1 else 'pendientes'}"
    pdf.cell(0, 5, _texto(resumen + "."), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1)
    _tabla(pdf, materiales, _observaciones_por_material(cotizacion))

    generales = [r.observaciones for r in recepciones if r.observaciones]
    if generales:
        _titulo(pdf, "OBSERVACIONES")
        pdf.set_font("Helvetica", size=8.5)
        for texto in generales:
            pdf.multi_cell(0, 5, _texto(texto), new_x="LMARGIN", new_y="NEXT")

    if fotos:
        _fotos(pdf, fotos)

    for recepcion in recepciones:
        _guia(pdf, next((f for f in recepcion.fotos if _es_guia(f)), None))
    return bytes(pdf.output())
