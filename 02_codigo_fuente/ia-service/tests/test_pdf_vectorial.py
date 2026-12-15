"""
Lectura de PDF de CAD por geometría (app/services/pdf_vectorial.py), sin IA.

PDF vectoriales generados en la prueba con medidas conocidas: rectángulos
con el operador `re` y polilíneas cerradas con remates, las dos formas en
que AutoCAD los exporta. También planos con el dibujo girado y páginas
con /Rotate (SQ-197).
"""

import io

import pytest
from PIL import Image

from app.services import ia, lectura
from app.services.pdf_vectorial import interpretar_pdf_vectorial
from tests.fabricas_pdf import crear_pdf, crear_pdf_rotado, pagina, pagina_girada


def _tipos(resultado):
    return sorted((b.paneles_largo, b.paneles_ancho, b.repeticiones, b.orientacion) for b in resultado.bloques)


@pytest.mark.parametrize("como", ["re", "polilinea"])
def test_bloques_exactos_como_el_boceto_de_cad(como):
    """Dos tipos, como San Pablo: 6 × 28 y 4 × 28 (a escala menor para la prueba)."""
    bloques = [(80 + c * 60, 100 + f * 100, 6, 28) for c in range(2) for f in range(3)]
    bloques += [(250 + c * 45, 100 + f * 100, 4, 28) for c in range(2) for f in range(2)]
    r = interpretar_pdf_vectorial(crear_pdf(pagina(bloques, como)))
    assert r.metodo == "pdf" and r.formato == "pdf"
    assert _tipos(r) == [(4, 28, 4, "vertical"), (6, 28, 6, "vertical")]
    assert "geometría del PDF" in r.advertencias[0]


def test_paneles_con_el_lado_mayor_vertical():
    """Si el panel está parado, A corre de izquierda a derecha: orientación horizontal."""
    bloques = [(100, 100 + f * 60, 3, 4) for f in range(2)]  # 3 columnas de paneles parados
    contenido = "".join(
        f"{x0 + i * 3.12:.2f} {y0 + j * 6.48:.2f} 3.00 6.36 re S\n"
        for x0, y0, L, A in bloques for i in range(L) for j in range(A)
    )
    r = interpretar_pdf_vectorial(crear_pdf("0.5 G\n" + contenido))
    assert [(b.paneles_largo, b.paneles_ancho, b.repeticiones, b.orientacion) for b in r.bloques] == [(4, 3, 2, "horizontal")]


def test_varias_paginas_suman_los_bloques():
    r = interpretar_pdf_vectorial(crear_pdf(pagina([(100, 100, 4, 10)]), pagina([(100, 100, 4, 10), (200, 100, 4, 10)])))
    assert _tipos(r) == [(4, 10, 3, "vertical")]


def test_pdf_escaneado_no_tiene_geometria():
    buffer = io.BytesIO()
    Image.new("RGB", (842, 1191), "white").save(buffer, format="PDF")
    assert interpretar_pdf_vectorial(buffer.getvalue()) is None


def test_rectangulos_cuadrados_no_son_paneles():
    cuadrados = "".join(f"{100 + i * 6:.2f} 100 5 5 re S\n" for i in range(20))
    assert interpretar_pdf_vectorial(crear_pdf(cuadrados)) is None


def test_pdf_ilegible_devuelve_none():
    assert interpretar_pdf_vectorial(b"%PDF-1.7\n" + b"0" * 100) is None


def test_un_pdf_de_cad_no_llama_a_la_ia(monkeypatch):
    """Exacto, en segundos y sin costo: no debe haber ninguna llamada a la API."""
    def prohibido(*a, **k):
        raise AssertionError("no debía llamar a la API de Claude")

    monkeypatch.setattr(ia.httpx, "post", prohibido)
    r = lectura.interpretar_boceto(crear_pdf(pagina([(100, 100, 4, 24), (200, 100, 4, 24)])), "pdf")
    assert r.metodo == "pdf"
    assert _tipos(r) == [(4, 24, 2, "vertical")]


def test_un_pdf_sin_geometria_pasa_a_la_ia(monkeypatch):
    llamadas = []
    monkeypatch.setattr(lectura, "interpretar_con_ia", lambda contenido, formato: llamadas.append(formato) or "ia")
    buffer = io.BytesIO()
    Image.new("RGB", (842, 1191), "white").save(buffer, format="PDF")
    assert lectura.interpretar_boceto(buffer.getvalue(), "pdf") == "ia"
    assert llamadas == ["pdf"]


def _bloques_girados(grados: float, segundo_giro: float | None = None) -> list[tuple[float, float, int, int, float]]:
    """Cuatro bloques de 6 × 28 y dos de 4 × 28, como en San Pablo, todos con el mismo giro salvo que se indique otro."""
    otro = grados if segundo_giro is None else segundo_giro
    bloques = [(200 + c * 160, 200 + f * 160, 6, 28, grados) for c in range(2) for f in range(2)]
    bloques += [(200 + c * 160, 600, 4, 28, otro) for c in range(2)]
    return bloques


@pytest.mark.parametrize("como", ["polilinea", "lineas"])
@pytest.mark.parametrize(
    "grados, orientacion",
    [(2, "vertical"), (30, "vertical"), (63.8, "horizontal"), (120, "horizontal")],
)
def test_plano_girado_se_lee_por_geometria(grados, orientacion, como):
    """Antes, con el dibujo girado aunque sea 2°, no se encontraban los paneles y el plano iba a la IA."""
    r = interpretar_pdf_vectorial(crear_pdf(pagina_girada(_bloques_girados(grados), como)))
    assert r is not None and r.metodo == "pdf"
    assert _tipos(r) == [(4, 28, 2, orientacion), (6, 28, 4, orientacion)]


def test_bloques_con_giros_un_poco_distintos():
    """Como en un plano real: unos bloques a 63,8° y otros a 65°. Se cuentan todos."""
    r = interpretar_pdf_vectorial(crear_pdf(pagina_girada(_bloques_girados(63.8, segundo_giro=65))))
    assert _tipos(r) == [(4, 28, 2, "horizontal"), (6, 28, 4, "horizontal")]


@pytest.mark.parametrize("como", ["polilinea", "lineas"])
@pytest.mark.parametrize("grados", [12.34, 37.27, 63.84])
def test_paneles_grandes_con_giro_que_no_cae_en_una_decima(grados, como):
    """
    Caso de Joseph en la revisión del #156: con paneles de 20 puntos, un giro
    redondeado a 0,1° corre el extremo del lado largo más que DESVIO_EJE y no
    salía ningún panel. Se endereza con el promedio de los giros reales.
    """
    bloques = [(250 + c * 300, 150 + f * 300, 4, 6, grados) for c in range(2) for f in range(2)]
    r = interpretar_pdf_vectorial(crear_pdf(pagina_girada(bloques, como, largo=21.2, corto=10.0)))
    assert r is not None
    assert [(b.paneles_largo, b.paneles_ancho, b.repeticiones) for b in r.bloques] == [(4, 6, 4)]


def test_plano_girado_con_vertices_redondeados_como_el_caso_de_referencia():
    """
    El PDF real del caso de referencia (girado 53°) redondea cada vértice a 0,12 puntos
    y dibuja cada panel dos veces. Los lados quedan con casi un grado de
    diferencia entre sí y antes salían cientos de bloques de 1 × 2.
    """
    contenido = pagina_girada(_bloques_girados(53.1), paso=0.12, veces=2)
    r = interpretar_pdf_vectorial(crear_pdf(contenido))
    assert _tipos(r) == [(4, 28, 2, "horizontal"), (6, 28, 4, "horizontal")]
    assert not any("repetidos" in a for a in r.advertencias)


def test_texto_girado_no_se_confunde_con_paneles():
    """Tramos sueltos con otro giro (rótulos, cotas) no agregan paneles ni avisos."""
    rotulos = "".join(f"{100 + i * 7:.2f} 1100 m {103 + i * 7:.2f} 1105 l S\n" for i in range(40))
    r = interpretar_pdf_vectorial(crear_pdf(pagina_girada(_bloques_girados(30)) + rotulos))
    assert _tipos(r) == [(4, 28, 2, "vertical"), (6, 28, 4, "vertical")]
    assert not any("rectángulos" in a for a in r.advertencias)


@pytest.mark.parametrize("rotacion", [90, 180, 270])
def test_pagina_con_rotate_da_los_mismos_bloques(rotacion):
    """
    Con /Rotate el visor muestra la hoja girada. L, A y B no cambian; la
    orientación se lee como se ve la hoja en pantalla.
    """
    contenido = pagina([(100, 100 + f * 100, 6, 28) for f in range(3)])
    r = interpretar_pdf_vectorial(crear_pdf_rotado(contenido, rotacion))
    esperada = "vertical" if rotacion == 180 else "horizontal"
    assert _tipos(r) == [(6, 28, 3, esperada)]


def test_un_plano_girado_no_llama_a_la_ia(monkeypatch):
    def prohibido(*a, **k):
        raise AssertionError("no debía llamar a la API de Claude")

    monkeypatch.setattr(ia.httpx, "post", prohibido)
    r = lectura.interpretar_boceto(crear_pdf(pagina_girada(_bloques_girados(30))), "pdf")
    assert r.metodo == "pdf"
