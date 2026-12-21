"""
Proforma en PDF (envío por correo y por WhatsApp).

Se prueba que cada dato salga, en el orden de la proforma real, y que no
falle sin los datos opcionales. El texto se lee con pypdf.
"""

import io
import re
from decimal import Decimal

from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.services import documentos_pdf
from app.services.documentos_pdf import _latin1
from tests.test_proforma_documentos import (  # noqa: F401
    _cotizacion_con_materiales,
    datos_oferente,
    settings,
    sin_datos_oferente,
)


def _texto_pdf(contenido: bytes) -> str:
    """Todo el texto del PDF en una sola línea, con los espacios normalizados."""
    lector = PdfReader(io.BytesIO(contenido))
    texto = " ".join(pagina.extract_text() for pagina in lector.pages)
    return re.sub(r"\s+", " ", texto)


def test_es_un_pdf_con_titulo(db: Session, datos_oferente) -> None:  # noqa: F811
    contenido = documentos_pdf.generar_pdf(_cotizacion_con_materiales(db))

    assert contenido.startswith(b"%PDF-")
    lector = PdfReader(io.BytesIO(contenido))
    assert lector.metadata.title == "Proforma CT-130-2026"
    assert len(lector.pages) >= 1


def test_encabezado_recuadros_concepto_y_franja(db: Session, datos_oferente) -> None:  # noqa: F811
    texto = _texto_pdf(documentos_pdf.generar_pdf(_cotizacion_con_materiales(db, total_paneles=80)))

    assert "PROFORMA" in texto
    assert "No. CT-130-2026" in texto
    assert "26 de octubre de 2026" in texto
    assert "DATOS DEL OFERENTE" in texto and "CLIENTE / DIRECCIÓN" in texto
    assert "Empresa de prueba S.A.S." in texto and "RUC: 0000000000001" in texto
    assert "SolarAndes Instalaciones" in texto and "Proyecto: Planta El Carmen" in texto
    assert "PANEL: 565 Wp" in texto
    for dato in ("POTENCIA", "45,20 KWp", "N. PANELES", "80 u", "PLAZO", "20 días", "GARANTÍA", "10 años"):
        assert dato in texto
    assert "Producto fabricado en Ecuador" in texto


def test_materiales_en_el_orden_de_la_proforma_real(db: Session, datos_oferente) -> None:  # noqa: F811
    texto = _texto_pdf(documentos_pdf.generar_pdf(_cotizacion_con_materiales(db)))

    assert "Código" in texto and "Descripción" in texto and "P. Unit." in texto
    assert texto.index("VARL1") < texto.index("HEX1_B")
    assert "120,00" in texto and "$ 300,00" in texto
    assert "400,00" in texto and "$ 140,00" in texto
    assert "VARILLA CORRUGADA CON PUNTA Y CABEZA ROSCADA" in texto


def test_resumen_notas_pagos_vigencia_banco_y_firma(db: Session, datos_oferente) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db, precio_wp=Decimal("0.0380"))

    texto = _texto_pdf(documentos_pdf.generar_pdf(cotizacion))

    assert "SUBTOTAL: $ 440,00" in texto
    assert "IVA 15%: $ 66,00" in texto
    assert "TOTAL: $ 506,00" in texto
    assert "PRECIO: $ 0,0380 USD/Wp" in texto
    assert "- Distribución: L=4 PANELES; A=28 PANELES; 12 BLOQUES." in texto
    # La raya de la nota no existe en las fuentes del PDF: sale como guion
    assert "la fábrica HEXTRUCTURE-IBARRA." in texto
    assert "FORMA DE PAGO" in texto and "VALORES SIN IVA" not in texto
    assert "Anticipo" in texto and "$ 132,00" in texto and "$ 176,00" in texto
    assert "Total sin I.V.A." in texto and "$ 440,00" in texto
    # Cierra igual que el Excel: el último valor es el TOTAL del resumen
    assert re.search(r"Total con I\.V\.A\. \$ 506,00", texto)
    assert "I.V.A. 15% $ 66,00" in texto
    assert f"VIGENCIA DE LA OFERTA: {settings.PROFORMA_VALIDEZ_DIAS} DÍAS." in texto
    assert "Banco: Banco de Prueba" in texto
    assert "FIG. REFERENCIAL ELEMENTOS" in texto
    assert "L=4 ; A=28 : 12 BLOQUES" in texto
    assert "Representante de Prueba" in texto and "REPRESENTANTE LEGAL" in texto


def test_sin_datos_del_oferente_no_falla_y_omite_las_secciones(db: Session, sin_datos_oferente) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db, numero_proforma=None, cliente_email=None, cliente_telefono=None)

    texto = _texto_pdf(documentos_pdf.generar_pdf(cotizacion))

    assert "Proforma (borrador)" in texto
    assert "RUC:" not in texto
    assert "DATOS BANCARIOS" not in texto
    assert "Atentamente" not in texto


def test_vigencia_con_la_nota_configurada(db: Session, datos_oferente, monkeypatch) -> None:  # noqa: F811
    monkeypatch.setattr(settings, "PROFORMA_NOTA_VIGENCIA", "Precios sujetos al costo del acero")

    texto = _texto_pdf(documentos_pdf.generar_pdf(_cotizacion_con_materiales(db)))

    assert f"VIGENCIA DE LA OFERTA: {settings.PROFORMA_VALIDEZ_DIAS} DÍAS - Precios sujetos al costo del acero" in texto


def test_sin_tramos_propios_usa_los_de_la_configuracion(db: Session, datos_oferente) -> None:  # noqa: F811
    """Una cotización de antes de SQ-213 no tiene tramos_pago_cotizacion: la tabla no debe salir vacía."""
    texto = _texto_pdf(documentos_pdf.generar_pdf(_cotizacion_con_materiales(db, pagos=[])))

    assert "30% Anticipo $ 132,00" in texto
    assert "40% Entrega $ 176,00" in texto
    assert "30% A 60 días de la entrega $ 132,00" in texto


def test_sin_proyecto_no_falla(db: Session, sin_datos_oferente) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db, numero_proforma=None, proyecto_nombre=None)

    texto = _texto_pdf(documentos_pdf.generar_pdf(cotizacion))

    assert "Proforma (borrador)" in texto
    assert "Proyecto:" not in texto


def test_cero_paneles_o_cero_potencia_se_muestran_como_cero(db: Session, sin_datos_oferente) -> None:  # noqa: F811
    """Cero es un valor, no "sin configurar": la franja muestra 0 y no una raya."""
    cotizacion = _cotizacion_con_materiales(db, potencia_kwp=Decimal("0"), total_paneles=0)

    texto = _texto_pdf(documentos_pdf.generar_pdf(cotizacion))

    assert "0,00 KWp" in texto and "0 u" in texto


def test_sin_potencia_ni_paneles_deja_la_franja_con_guion(db: Session, sin_datos_oferente) -> None:  # noqa: F811
    cotizacion = _cotizacion_con_materiales(db, potencia_kwp=None)

    texto = _texto_pdf(documentos_pdf.generar_pdf(cotizacion))

    assert "KWp" not in texto
    assert "PANEL:" not in texto


def test_muchos_materiales_pasan_a_otra_pagina_sin_cortarse(db: Session, datos_oferente, monkeypatch) -> None:  # noqa: F811
    monkeypatch.setattr(settings, "PROFORMA_NOTAS", tuple(f"Nota de prueba número {i}." for i in range(30)))

    contenido = documentos_pdf.generar_pdf(_cotizacion_con_materiales(db))

    assert len(PdfReader(io.BytesIO(contenido)).pages) >= 2
    assert "Nota de prueba número 29." in _texto_pdf(contenido)


def test_caracteres_fuera_de_latin1_se_reemplazan() -> None:
    assert _latin1("S.A.S. – Ibarra — “Ø=7.5°” ñ") == 'S.A.S. - Ibarra - "Ø=7.5°" ñ'
    assert _latin1("panel ☀") == "panel ?"
