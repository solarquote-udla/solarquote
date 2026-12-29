"""
Lectura de bocetos PDF por geometría (RF-04, sin IA).

Un PDF exportado de AutoCAD conserva los paneles como trazos vectoriales:
cada panel es un rectángulo pequeño, a veces dibujado con un operador de
rectángulo y a veces como tramos de polilínea. Si se encuentran esos
rectángulos, el boceto se lee igual que un DXF (bloques_desde_rectangulos
de dxf.py), con conteos exactos. En la prueba con el boceto real de San
Pablo dio 4×28 ×20... y 4.704 paneles, igual que el conteo a mano, donde la
IA con imágenes estimaba A=26.

Si no hay rectángulos de panel (PDF escaneado o paneles como imagen),
devuelve None y el servicio usa la IA con el mosaico de imágenes.

Cómo se encuentran los paneles:
0. Si cada panel viene dibujado como figura cerrada de cuatro vértices, se
   toma directo (_paneles_por_figuras), con holgura para el redondeo del
   PDF. Si no, o si así se encuentran menos, se sigue con los tramos:
1. Se toman todos los tramos rectos del dibujo y se mide su giro. Si el
   plano está girado (SQ-197), los lados de los paneles comparten un giro
   distinto de 0°: el dibujo se endereza con ese giro antes de buscar. Se
   revisa cada giro con muchos tramos, porque en un mismo plano hay bloques
   girados apenas distinto (en un plano real, 63,8° y 65°).
2. Con el dibujo derecho, el largo de tramo horizontal más repetido y el
   vertical más repetido son los lados del panel (deben tener proporción de
   panel: entre 1,3 y 3).
3. Un panel es un par de tramos horizontales de ese largo, alineados, a la
   distancia del lado vertical. Se descartan los repetidos (un mismo panel
   dibujado dos veces, o con tramos partidos).
4. Los centros se devuelven al giro original, y el resto es igual que en el
   DXF. Una página con /Rotate no necesita nada aparte: pdfplumber ya
   entrega las coordenadas como se ve la hoja.
"""

from __future__ import annotations

import bisect
import io
import math
from collections import Counter, defaultdict

import pdfplumber
from pdfminer.pdfparser import PDFSyntaxError
from pdfplumber.utils.exceptions import PdfminerException

from app.schemas.boceto import BloqueEscalonado, BloqueDetectado, ResultadoInterpretacion
from app.services.dxf import SinPaneles, _Rect, bloques_desde_rectangulos

# Un tramo es horizontal o vertical si se desvía menos que esto (puntos PDF)
DESVIO_EJE = 0.02
# Tramos más cortos que esto son uniones o remates del dibujo, no lados
TRAMO_MINIMO = 0.5
# Proporción largo / corto de un panel fotovoltaico (2278 × 1134 mm ≈ 2)
PROPORCION_MINIMA, PROPORCION_MAXIMA = 1.3, 3.0
# PDF que pdfminer no puede leer (dañado, protegido o no es PDF): se pasa a la IA
PDF_ILEGIBLE = (PdfminerException, PDFSyntaxError, ValueError, TypeError, KeyError)
# Con menos paneles que esto no se considera un plano de paneles
PANELES_MINIMOS = 4
MAXIMO_PAGINAS = 3
# Un giro del dibujo se revisa si tiene al menos estos tramos (unos 4 paneles)
TRAMOS_MINIMOS_POR_GIRO = 4 * PANELES_MINIMOS
# Giros que se revisan como máximo por página (bloques con giros distintos)
GIROS_MAXIMOS = 6
# Dos giros más cercanos que esto (grados) son el mismo
GIRO_YA_REVISADO = 0.3
# Un panel dibujado como figura cerrada: cuánto puede estar corrido un
# vértice por el redondeo del PDF (puntos), cuánto puede desviarse el ángulo
# recto (grados) y cuánto puede variar cada lado frente a la medida típica
HOLGURA_VERTICE = 0.3
DESVIO_ANGULO_RECTO = 4
TOLERANCIA_FIGURA = 0.06


def _tramos(pagina) -> list[tuple[tuple[float, float], tuple[float, float]]]:
    """Tramos rectos del dibujo (líneas, polilíneas y rectángulos), con y hacia arriba como en el DXF."""
    tramos = []
    for objeto in pagina.curves + pagina.lines:
        puntos = [(x, -y) for x, y in objeto.get("pts") or []]
        tramos += zip(puntos, puntos[1:])
    for r in pagina.rects:
        x0, x1, arriba, abajo = r["x0"], r["x1"], -r["top"], -r["bottom"]
        tramos += [
            ((x0, arriba), (x1, arriba)),
            ((x0, abajo), (x1, abajo)),
            ((x0, arriba), (x0, abajo)),
            ((x1, arriba), (x1, abajo)),
        ]
    return tramos


def _giros_del_dibujo(tramos) -> list[float]:
    """
    Giros del dibujo en [0, 90), del más repetido al menos repetido. Los
    cuatro lados de un panel tienen el mismo giro módulo 90°, así que en un
    plano girado los paneles se notan como un giro con muchos tramos.

    Los tramos se juntan por décima de grado, pero se devuelve el promedio
    de sus giros reales: con paneles grandes, enderezar con el giro
    redondeado (63,8° en vez de 63,84°) corre el extremo del lado largo más
    que DESVIO_EJE y no sale ningún panel (revisión de Joseph del #156).
    """
    reales: list[float] = []
    conteo: Counter = Counter()
    for (x0, y0), (x1, y1) in tramos:
        if math.hypot(x1 - x0, y1 - y0) > TRAMO_MINIMO:
            giro = math.degrees(math.atan2(y1 - y0, x1 - x0)) % 90
            reales.append(giro)
            conteo[round(giro, 1) % 90] += 1
    elegidos: list[float] = []
    for giro, cantidad in conteo.most_common():
        if cantidad < TRAMOS_MINIMOS_POR_GIRO or len(elegidos) == GIROS_MAXIMOS:
            break
        # Un mismo giro redondeado a dos décimas vecinas se revisa una sola vez
        if all(_diferencia_de_giro(giro, g) > GIRO_YA_REVISADO for g in elegidos):
            elegidos.append(giro)
    return [_giro_promedio(giro, reales) for giro in elegidos]


def _diferencia_de_giro(a: float, b: float) -> float:
    d = abs(a - b) % 90
    return min(d, 90 - d)


def _giro_promedio(giro: float, reales: list[float]) -> float:
    """Promedio de los giros reales a menos de 0,1° de `giro`, con cuidado en el paso de 90° a 0°."""
    desvios = [(g - giro + 45) % 90 - 45 for g in reales]
    cercanos = [d for d in desvios if abs(d) < 0.1]
    return (giro + sum(cercanos) / len(cercanos)) % 90 if cercanos else giro


def _girar(x: float, y: float, grados: float) -> tuple[float, float]:
    t = math.radians(grados)
    return x * math.cos(t) - y * math.sin(t), x * math.sin(t) + y * math.cos(t)


def _paneles_alineados(tramos) -> tuple[list[tuple[float, float]], float, float]:
    """Centros de los paneles con lados horizontales y verticales, y el ancho y alto del panel."""
    horizontales: list[tuple[float, float, float]] = []  # (centro x, y, largo)
    verticales: list[float] = []  # largos
    for (x0, y0), (x1, y1) in tramos:
        if abs(y0 - y1) < DESVIO_EJE and abs(x1 - x0) > TRAMO_MINIMO:
            horizontales.append(((x0 + x1) / 2, y0, abs(x1 - x0)))
        elif abs(x0 - x1) < DESVIO_EJE and abs(y1 - y0) > TRAMO_MINIMO:
            verticales.append(abs(y1 - y0))
    if not horizontales or not verticales:
        return [], 0.0, 0.0

    ancho = Counter(round(largo, 1) for *_, largo in horizontales).most_common(1)[0][0]
    alto = Counter(round(largo, 1) for largo in verticales).most_common(1)[0][0]
    if not PROPORCION_MINIMA <= max(ancho, alto) / min(ancho, alto) <= PROPORCION_MAXIMA:
        return [], 0.0, 0.0

    # Pares de tramos horizontales del ancho del panel, uno sobre otro a la distancia del alto
    aristas = [(cx, y) for cx, y, largo in horizontales if abs(largo - ancho) / ancho < 0.04]
    por_columna: dict[int, list[float]] = defaultdict(list)
    for cx, y in aristas:
        por_columna[round(cx / (ancho / 4))].append(y)
    for ys in por_columna.values():
        ys.sort()

    centros: list[tuple[float, float]] = []
    vistos: dict[tuple[int, int], list[tuple[float, float]]] = defaultdict(list)
    for cx, y in aristas:
        columna = round(cx / (ancho / 4))
        for c in (columna - 1, columna, columna + 1):
            ys = por_columna.get(c, [])
            i = bisect.bisect_left(ys, y + alto * 0.9)
            if i < len(ys) and ys[i] <= y + alto * 1.1:
                x, yc = cx, (y + ys[i]) / 2
                celda = (round(x / ancho), round(yc / alto))
                repetido = any(
                    abs(x - a) < 0.3 * ancho and abs(yc - b) < 0.3 * alto
                    for dx in (-1, 0, 1)
                    for dy in (-1, 0, 1)
                    for a, b in vistos[(celda[0] + dx, celda[1] + dy)]
                )
                if not repetido:
                    vistos[celda].append((x, yc))
                    centros.append((x, yc))
                break
    return centros, ancho, alto


def _paneles_por_tramos(tramos) -> list[_Rect]:
    """
    Paneles armados con tramos sueltos, con el dibujo derecho o girado. Para
    cada giro con muchos tramos se endereza el dibujo, se buscan los paneles
    con lados horizontales y verticales y se devuelven al giro original.
    """
    grupos: list[list[_Rect]] = []
    for giro in _giros_del_dibujo(tramos):
        derechos = [(_girar(*a, -giro), _girar(*b, -giro)) for a, b in tramos]
        centros, ancho, alto = _paneles_alineados(derechos)
        if len(centros) < PANELES_MINIMOS:
            continue
        largo, corto = max(ancho, alto), min(ancho, alto)
        angulo = (giro + (0.0 if ancho >= alto else 90.0)) % 180  # dirección del lado mayor
        grupos.append([_Rect(*_girar(x, y, giro), largo, corto, angulo) for x, y in centros])
    if not grupos:
        return []

    # Con un giro de más tramos que no son paneles (texto, sombreado) pueden
    # salir rectángulos de otro tamaño: se quedan solo los del tamaño del
    # grupo con más paneles.
    base = max(grupos, key=len)[0]
    return [
        r
        for grupo in grupos
        for r in grupo
        if abs(r.largo - base.largo) / base.largo < 0.04 and abs(r.corto - base.corto) / base.corto < 0.04
    ]


def _figura_de_panel(puntos: list[tuple[float, float]]) -> _Rect | None:
    """
    Rectángulo a partir de una figura cerrada de cuatro vértices, con la
    holgura del redondeo del PDF. El lado mayor se toma como el promedio de
    los dos lados mayores: en un plano girado cada vértice está corrido
    hasta una décima de punto y el giro de un solo lado varía casi un grado.
    """
    if len(puntos) == 5 and math.dist(puntos[0], puntos[-1]) < HOLGURA_VERTICE:
        puntos = puntos[:4]
    if len(puntos) != 4:
        return None
    p0, p1, p2, p3 = puntos
    a = (p1[0] - p0[0], p1[1] - p0[1])
    b = (p2[0] - p1[0], p2[1] - p1[1])
    la, lb = math.hypot(*a), math.hypot(*b)
    if min(la, lb) < TRAMO_MINIMO:
        return None
    if math.dist((p0[0] + b[0], p0[1] + b[1]), p3) > HOLGURA_VERTICE:
        return None
    if abs(a[0] * b[0] + a[1] * b[1]) / (la * lb) > math.sin(math.radians(DESVIO_ANGULO_RECTO)):
        return None
    if la >= lb:
        largo, corto = la, lb
        vx, vy = p1[0] - p0[0] + p2[0] - p3[0], p1[1] - p0[1] + p2[1] - p3[1]
    else:
        largo, corto = lb, la
        vx, vy = p2[0] - p1[0] + p3[0] - p0[0], p2[1] - p1[1] + p3[1] - p0[1]
    cx = sum(p[0] for p in puntos) / 4
    cy = sum(p[1] for p in puntos) / 4
    return _Rect(cx, cy, largo, corto, math.degrees(math.atan2(vy, vx)) % 180)


def _paneles_por_figuras(pagina) -> list[_Rect]:
    """
    Paneles dibujados cada uno como figura cerrada, como en el plano del
    caso de referencia: girados 53° y con las esquinas redondeadas a 0,12 puntos, así
    que los tramos no quedan alineados y _paneles_por_tramos no los
    encuentra. Cada panel venía dibujado dos veces (contorno y relleno).
    """
    figuras = [_figura_de_panel([(x, -y) for x, y in objeto.get("pts") or []]) for objeto in pagina.curves + pagina.lines]
    figuras = [f for f in figuras if f is not None and PROPORCION_MINIMA <= f.largo / f.corto <= PROPORCION_MAXIMA]
    if len(figuras) < PANELES_MINIMOS:
        return []

    # El tamaño más repetido es el panel; con el redondeo, cada lado varía
    # un par de por ciento, así que a todos se les da la medida típica.
    tamano, _ = Counter((round(f.largo / 0.25), round(f.corto / 0.25)) for f in figuras).most_common(1)[0]
    parecidas = [f for f in figuras if abs(f.largo / 0.25 - tamano[0]) <= 1.5 and abs(f.corto / 0.25 - tamano[1]) <= 1.5]
    largo = sorted(f.largo for f in parecidas)[len(parecidas) // 2]
    corto = sorted(f.corto for f in parecidas)[len(parecidas) // 2]

    paneles: list[_Rect] = []
    vistos: dict[tuple[int, int], list[_Rect]] = defaultdict(list)
    for f in parecidas:
        if abs(f.largo - largo) / largo > TOLERANCIA_FIGURA or abs(f.corto - corto) / corto > TOLERANCIA_FIGURA:
            continue
        celda = (round(f.cx / corto), round(f.cy / corto))
        repetido = any(
            math.dist((f.cx, f.cy), (otro.cx, otro.cy)) < 0.3 * corto
            for dx in (-1, 0, 1)
            for dy in (-1, 0, 1)
            for otro in vistos[(celda[0] + dx, celda[1] + dy)]
        )
        if not repetido:
            panel = _Rect(f.cx, f.cy, largo, corto, f.angulo)
            vistos[celda].append(panel)
            paneles.append(panel)
    return paneles


def _rectangulos_de_panel(pagina) -> list[_Rect]:
    """
    Paneles de la página. Se buscan de las dos formas en que llegan en los
    PDF de CAD (figuras cerradas o tramos sueltos) y se usa la que encuentra
    más.
    """
    por_figuras = _paneles_por_figuras(pagina)
    por_tramos = _paneles_por_tramos(_tramos(pagina))
    return max(por_figuras, por_tramos, key=len)


def _leer(contenido: bytes) -> tuple[Counter, dict[tuple[int, int], str], list[str], list[BloqueEscalonado]]:
    tipos: Counter = Counter()
    todos_escalonados: list[BloqueEscalonado] = []
    orientaciones: dict[tuple[int, int], str] = {}
    advertencias: list[str] = []
    with pdfplumber.open(io.BytesIO(contenido)) as documento:
        for pagina in documento.pages[:MAXIMO_PAGINAS]:
            rects = _rectangulos_de_panel(pagina)
            if len(rects) < PANELES_MINIMOS:
                continue
            try:
                bloques, avisos, _dibujo, escalonados = bloques_desde_rectangulos(rects)
            except SinPaneles:
                continue
            for b in bloques:
                tipos[(b.paneles_largo, b.paneles_ancho)] += b.repeticiones
                orientaciones[(b.paneles_largo, b.paneles_ancho)] = b.orientacion
            advertencias += [a for a in avisos if a not in advertencias]
            todos_escalonados += escalonados
        if len(documento.pages) > MAXIMO_PAGINAS and tipos:
            advertencias.append(
                f"El PDF tiene {len(documento.pages)} páginas: se leyeron las {MAXIMO_PAGINAS} primeras."
            )
    return tipos, orientaciones, advertencias, todos_escalonados


def interpretar_pdf_vectorial(contenido: bytes) -> ResultadoInterpretacion | None:
    """El boceto leído de la geometría del PDF, o None si no trae paneles dibujados como vectores."""
    try:
        tipos, orientaciones, advertencias, escalonados = _leer(contenido)
    except PDF_ILEGIBLE:
        return None

    if not tipos:
        return None

    orden = sorted(tipos.items(), key=lambda item: (-item[1], -item[0][1], -item[0][0]))
    bloques = [
        BloqueDetectado(
            etiqueta=chr(65 + i) if i < 26 else None,
            paneles_largo=L,
            paneles_ancho=A,
            repeticiones=b,
            orientacion=orientaciones[(L, A)],
        )
        for i, ((L, A), b) in enumerate(orden)
    ]
    advertencias.insert(0, "Leído de la geometría del PDF, sin IA: los paneles están dibujados como vectores.")
    return ResultadoInterpretacion(
        formato="pdf", metodo="pdf", bloques=bloques, advertencias=advertencias, escalonados=escalonados
    )
