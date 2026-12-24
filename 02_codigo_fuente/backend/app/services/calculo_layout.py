"""
Generación del layout solar (RF-03).

Funciones puras, sin base de datos: reciben polígonos y números, devuelven
bloques. Así se prueban con terrenos cuyo óptimo se calcula a mano.

Modelo del bloque
-----------------
Se sigue la notación de HEXtructure (una cotización real: L=4, A=28):

    L  paneles en el "largo" del bloque: la dirección de la pendiente.
       Siempre par: la estructura apoya los paneles de a dos sobre
       soportes en A y en V.
    A  paneles en el "ancho" del bloque: la dirección larga, a lo largo
       de las filas.

El panel va con su lado mayor en la dirección de L. Entre panel y panel
queda una separación: a lo largo (entre las filas de la pendiente) y a lo
ancho (el clamp intermedio). En metros:

    largo_m = L · lado_mayor + (L − 1) · sep_largo
    ancho_m = A · lado_menor + (A − 1) · sep_ancho

L y A los elige el Gerente: dependen del cliente, del terreno y de cuántos
paneles conecta a cada MPPT del inversor (revisión con HEXtructure del
17 de noviembre de 2026: 8 × 13, 8 × 24, 10 × 28, 22 × 28, 2 × 30). Sin A,
se usa el bloque compacto.

Bloque compacto (antisísmico): A = 3 · L, contado en paneles (4 × 12,
8 × 24, 2 × 6). Es una recomendación de HEXtructure, no una regla: los
bloques que se aparten más de la tolerancia (±20 % por defecto) se marcan
como no compactos y se avisa, pero no se descartan.

Orientación
-----------
Las filas (dirección de A) corren de norte a sur y la pendiente (L) va de
este a oeste, como en el plano de San Pablo del Lago. `orientacion_norte`
del terreno indica hacia dónde apunta el norte, en grados medidos en
sentido horario desde el eje +Y del canvas. Si no está definida, se toma
el eje +Y como norte y se advierte.

Los bloques también se pueden alinear con el terreno, como en los planos
reales de HEXtructure: se aprovecha mejor el área a
cambio de una orientación distinta a la del norte. Para cada dirección de
lado del terreno se prueban las dos posiciones del bloque, con las filas a
lo largo del lado y de través, y se queda la que ubica más paneles. Las
dos orientaciones se calculan siempre, para avisar cuál conviene.

Algoritmo
---------
1. Área útil = terreno − unión de caminos.
2. Se rota el área útil para que el norte quede hacia +Y.
3. Se recorre el ancho del terreno en franjas verticales del ancho de un
   bloque, separadas por el pasillo este-oeste.
4. En cada franja se calculan los tramos verticales libres: aquellos en
   los que la franja completa cae dentro del área útil. La proyección de
   cada obstáculo conexo sobre el eje Y es un intervalo, así que el
   cálculo es exacto, no un muestreo.
5. Cada tramo se llena desde abajo con bloques completos separados por
   el pasillo norte-sur. Lo que sobra al final del tramo se aprovecha
   con un bloque más corto (menos paneles en A), que suele quedar fuera
   de proporción y por eso sale en ámbar. Si ese bloque corto tendría
   menos paneles en A que el "A mínimo" del Gerente, no se genera: así
   no quedan bloques de una o dos filas que luego hay que borrar a mano
   (SQ-170).
6. Como el resultado depende de dónde arranca la primera franja, se
   prueban varios desfases y se queda el que ubica más paneles.

Dentro de un tramo, llenar desde el inicio es óptimo para una sola
dimensión; el único grado de libertad real es el desfase horizontal, y
por eso es el que se busca.

Caminos internos y de mantenimiento
-----------------------------------
Un camino de acceso solo resta área: los bloques lo esquivan. Un camino
interno o de mantenimiento es un pasillo que el usuario traza dentro de
la planta, así que los bloques se pegan a sus dos lados (revisión de
Joseph del 30 de noviembre: al volver a generar, los bloques se iban a
otro lado y el camino quedaba sin paneles):

- Sus bordes paralelos a las columnas anclan las columnas: de un lado
  terminan en el borde y del otro empiezan en él. Con anclas no se
  busca desfase: la posición la decide el camino.
- Sus bordes de través: el tramo que termina en el camino se llena desde
  el camino hacia afuera, así el bloque queda pegado y lo que sobra va
  al otro extremo.
- Con una capacidad pedida, se eligen primero los bloques más cercanos
  al camino y, entre ellos, los más cercanos a su centro: la planta
  queda a los dos lados del camino y no se mueve al volver a generar.
- Alineados al terreno, se prueba primero la dirección de esos caminos.
  Si los bloques quedan inclinados respecto del camino (por ejemplo,
  al norte con un camino diagonal), no pueden pegarse y se avisa.

Separaciones
------------
Entre bloques, el pasillo, uno este-oeste (entre franjas) y otro
norte-sur (entre bloques de una misma franja); no tienen que medir lo
mismo, porque el camino que necesita el mantenimiento entre franjas no
es el mismo que el que separa un bloque del siguiente en su fila (pedido
de Joseph, 28 de noviembre). Hasta el 25 de noviembre la separación
este-oeste podía crecer con la sombra calculada con la latitud; se quitó
porque la estructura va a 7,5° y en Ecuador el sol pasa alto (nunca
superaba el pasillo), el cliente no la usa y el cálculo aplicaba la
sombra del mediodía en la dirección equivocada. La latitud ya no cambia
el layout.
"""

import math
from bisect import bisect_left
from collections.abc import Sequence
from dataclasses import dataclass, field
from itertools import accumulate

from shapely.affinity import rotate
from shapely import STRtree
from shapely.geometry import Point, Polygon, box
from shapely.geometry.base import BaseGeometry
from shapely.ops import unary_union

from app.services.calculo_equipo import RELACION_DC_AC_MAXIMA, limites_string, numero_es


def _numero(valor: float, decimales: int = 1) -> str:
    """Sin ceros de más al final, como en la pantalla: 316, 1.209,6 y un pasillo de 1,25."""
    texto = numero_es(valor, decimales)
    return texto.rstrip("0").rstrip(",") if "," in texto else texto

# Bloque compacto (antisísmico): A = 3 · L, en paneles.
RELACION_OBJETIVO = 3.0

TOLERANCIA_DEFECTO = 0.20
# Lo normal entre bloques, según Santi (17 de diciembre): 1 m.
PASILLO_DEFECTO_M = 1.0
# Donde van los inversores el pasillo entre franjas es más ancho (Santi, 17
# de diciembre; se ve en las fotos de sus plantas). Cada cuántas franjas va
# depende del proyecto: por defecto no hay ninguno y se elige en el Paso 3.
PASILLO_INVERSORES_DEFECTO_M = 3.0
PANELES_LARGO_DEFECTO = 4
# Separación entre paneles dentro del bloque, en metros (HEXtructure,
# 17 de noviembre de 2026): 6 cm a lo largo, entre las filas de la
# pendiente, y 2 cm a lo ancho, donde va el clamp intermedio. Las
# funciones puras parten de 0 (bloque sin separaciones) para que un
# layout generado antes de este cambio se pueda reconstruir igual; la
# API usa estos valores.
SEPARACION_LARGO_DEFECTO_M = 0.06
SEPARACION_ANCHO_DEFECTO_M = 0.02
# A mínimo de los bloques cortos. 1 = sin mínimo (todo lo que entra se
# aprovecha), igual que antes de SQ-170. El valor que usará HEXtructure
# por defecto está pendiente de confirmar con el Gerente General.
PANELES_ANCHO_MINIMO_DEFECTO = 1

# Al recortar a la capacidad deseada, el último bloque nunca queda más
# angosto que esto, aunque "A mínimo" esté en 1 o 2: una estructura de
# soporte independiente de 1 o 2 paneles no es construible en la
# práctica, aunque la potencia instalada cuadre exacto (revisión de UX
# del 21 de noviembre de 2026, con el caso real de un terreno con camino
# y capacidad deseada que generaba un bloque de 4 × 1). Se prefiere
# instalar unos paneles de más, igual que ya hace "A mínimo" con el
# sobrante de un tramo (SQ-170). Esto es lo mismo, pero como piso fijo
# para que no haga falta subir "A mínimo" a mano cada vez. No aplica al
# resto del layout: maximizar paneles (sin capacidad deseada) sigue
# aprovechando el sobrante de un tramo tal como lo deje "A mínimo".
PANELES_ANCHO_MINIMO_RECORTE = 3

# Cuántos puntos de arranque se prueban para la primera franja. 24 deja el
# error de discretización por debajo del 5 % del paso horizontal, que es
# el margen que pide RNF-01.
DESFASES = 24

# Tolerancia geométrica en metros. Evita que un bloque apoyado justo en el
# borde se descarte por ruido de punto flotante.
_EPS = 1e-6
# Un borde de camino cuenta como paralelo a las columnas o de través si
# se aparta menos que esto, en grados.
TOLERANCIA_PARALELO_GRADOS = 2.0
# Distancia para decir que un bloque toca un camino o el borde de un tramo.
_TOCA = 1e-3

# Por debajo de esto un obstáculo es ruido numérico, no superficie.
_AREA_MINIMA = 1e-6


class LayoutImposible(ValueError):
    """No entra ningún bloque. El mensaje explica por qué y qué probar."""


# Entradas


@dataclass(frozen=True)
class PanelLayout:
    """Lo único del panel que el algoritmo necesita."""

    largo_mm: float
    ancho_mm: float
    potencia_wp: float
    angulo_montaje: float


@dataclass(frozen=True)
class InversorLayout:
    """Datos eléctricos del inversor. Todos opcionales, como en RF-02."""

    vmax_v: float | None = None
    vmin_v: float | None = None
    mppts: int | None = None
    strings_por_mppt: int | None = None


@dataclass(frozen=True)
class ParametrosLayout:
    paneles_largo: int = PANELES_LARGO_DEFECTO
    # Pasillo entre franjas (este-oeste) y entre bloques de una misma
    # franja (norte-sur). No tienen que medir lo mismo.
    pasillo_este_oeste_m: float = PASILLO_DEFECTO_M
    pasillo_norte_sur_m: float = PASILLO_DEFECTO_M
    tolerancia_proporcion: float = TOLERANCIA_DEFECTO
    capacidad_deseada_kwp: float | None = None
    paneles_ancho_minimo: int = PANELES_ANCHO_MINIMO_DEFECTO
    # A del bloque completo. None = bloque compacto (A = 3 · L).
    paneles_ancho: int | None = None
    separacion_largo_m: float = 0.0
    separacion_ancho_m: float = 0.0
    # Pasillo de inversores: cada `pasillo_inversores_cada` franjas, el
    # pasillo este-oeste mide `pasillo_inversores_m`. None = ninguno.
    pasillo_inversores_cada: int | None = None
    pasillo_inversores_m: float = PASILLO_INVERSORES_DEFECTO_M


# Salidas


@dataclass(frozen=True)
class Bloque:
    # Cuatro esquinas en coordenadas del terreno, en sentido antihorario.
    vertices: list[list[float]]
    paneles_largo: int
    paneles_ancho: int
    proporcion: float
    en_proporcion: bool
    tipo: str = ""

    @property
    def paneles(self) -> int:
        return self.paneles_largo * self.paneles_ancho


@dataclass(frozen=True)
class TipoBloque:
    """Bloques idénticos agrupados, como en los bocetos: 'Bloque A × 12'."""

    tipo: str
    paneles_largo: int
    paneles_ancho: int
    repeticiones: int
    proporcion: float
    en_proporcion: bool

    @property
    def paneles(self) -> int:
        return self.paneles_largo * self.paneles_ancho * self.repeticiones


@dataclass(frozen=True)
class Capacidad:
    deseada_kwp: float
    paneles_necesarios: int
    cabe: bool
    maxima_kwp: float
    instalada_kwp: float
    remanente_kwp: float


@dataclass(frozen=True)
class ElectricaInversor:
    """Strings de un inversor con los paneles de los bloques que tiene asignados."""

    paneles_por_string_min: int | None
    paneles_por_string_max: int | None
    paneles_por_string: int | None
    strings: int | None
    paneles_sin_string: int | None
    strings_por_mppt: int | None
    compatible: bool | None
    motivo: str | None


@dataclass(frozen=True)
class ResultadoLayout:
    bloques: list[Bloque]
    tipos: list[TipoBloque]
    total_paneles: int
    potencia_kwp: float
    paneles_ancho_ideal: int
    largo_bloque_m: float
    ancho_bloque_m: float
    separacion_este_oeste_m: float
    separacion_norte_sur_m: float
    area_util_m2: float
    area_ocupada_m2: float
    capacidad: Capacidad | None
    advertencias: list[str] = field(default_factory=list)
    # Necesarios para editar bloques después (SQ-64): con la orientación
    # y el ancho de un panel, un bloque se reconstruye a partir de su
    # esquina suroeste y su A. Es el giro de los bloques: el norte, o el
    # norte más el giro hacia el lado elegido.
    angulo_norte: float = 0.0
    lado_menor_m: float = 0.0
    separacion_largo_m: float = 0.0
    separacion_ancho_m: float = 0.0
    # El bloque completo cumple A = 3 · L dentro de la tolerancia.
    bloque_compacto: bool = True
    # Orientación usada y paneles que entran con cada una (para sugerir)
    orientacion_bloques: str = "norte"
    paneles_norte: int = 0
    paneles_terreno: int = 0


# Geometría del bloque


def construir_bloque(
    origen: tuple[float, float],
    largo_planta_m: float,
    ancho_m: float,
    angulo_norte: float,
) -> Polygon:
    """
    Rectángulo del bloque en coordenadas del terreno.

    `origen` es la esquina suroeste. Se lleva al marco local (norte hacia
    +Y), se arma el rectángulo alineado a los ejes y se devuelve girado
    al terreno. Es la misma construcción que usa `generar_layout`, así
    que un bloque generado y uno editado tienen la misma forma y el mismo
    orden de vértices: [SE, NE, NO, SO].
    """
    ox, oy = rotate(Point(origen), angulo_norte, origin=(0, 0)).coords[0]
    local = box(ox, oy, ox + largo_planta_m, oy + ancho_m)
    return rotate(local, -angulo_norte, origin=(0, 0))


def vertices_de(poligono: Polygon) -> list[list[float]]:
    """Cuatro esquinas redondeadas al milímetro, sin repetir la primera."""
    return [[round(x, 3), round(y, 3)] for x, y in list(poligono.exterior.coords)[:-1]]


def paneles_ancho_ideal(paneles_largo: int) -> int:
    """A del bloque compacto: 3 · L (4 × 12, 8 × 24, 2 × 6)."""
    return max(1, round(RELACION_OBJETIVO * paneles_largo))


def proporcion_bloque(paneles_largo: int, paneles_ancho: int) -> float:
    """A / L, en paneles. El bloque compacto da 3."""
    return paneles_ancho / paneles_largo


def medida_fila(paneles: int, lado_m: float, separacion_m: float) -> float:
    """Medida de una fila de paneles con su separación: n · lado + (n − 1) · sep."""
    return paneles * lado_m + max(0, paneles - 1) * separacion_m


def paneles_que_entran(medida_m: float, lado_m: float, separacion_m: float) -> int:
    """Cuántos paneles caben en una medida, con la separación entre ellos."""
    return math.floor((medida_m + separacion_m) / (lado_m + separacion_m) + _EPS)


def cumple_proporcion(proporcion: float, tolerancia: float) -> bool:
    return abs(proporcion / RELACION_OBJETIVO - 1) <= tolerancia + _EPS


# Tramos libres de una franja


def _poligonos(geometria: BaseGeometry) -> list[Polygon]:
    """Partes con área de cualquier geometría que devuelva Shapely."""
    if geometria.is_empty:
        return []
    if isinstance(geometria, Polygon):
        return [geometria] if geometria.area > _AREA_MINIMA else []
    partes = getattr(geometria, "geoms", [])
    return [p for g in partes for p in _poligonos(g)]


def _tramos_libres(
    util: BaseGeometry,
    x0: float,
    x1: float,
    y_min: float,
    y_max: float,
) -> list[tuple[float, float]]:
    """
    Intervalos de Y donde el rectángulo [x0, x1] × [y, y'] cabe entero.

    Lo que no es área útil dentro de la franja son obstáculos. Cada
    obstáculo conexo proyecta un intervalo continuo sobre Y, y en toda
    esa altura la franja completa queda bloqueada. Lo que no cubre
    ninguna proyección está libre.
    """
    franja = box(x0 + _EPS, y_min - 1, x1 - _EPS, y_max + 1)
    obstaculos = sorted(
        (p.bounds[1], p.bounds[3]) for p in _poligonos(franja.difference(util))
    )

    tramos: list[tuple[float, float]] = []
    cursor = y_min - 1
    for inicio, fin in obstaculos:
        if inicio > cursor:
            tramos.append((cursor, inicio))
        cursor = max(cursor, fin)
    if cursor < y_max + 1:
        tramos.append((cursor, y_max + 1))
    return tramos


@dataclass(frozen=True)
class _BloqueLocal:
    """Bloque en el marco rotado (norte hacia +Y), antes de volver al terreno."""

    x0: float
    y0: float
    x1: float
    y1: float
    paneles_ancho: int


def _llenar_tramo(
    inicio: float,
    fin: float,
    alto_bloque: float,
    lado_menor_m: float,
    separacion: float,
    paneles_ancho: int,
    paneles_ancho_minimo: int = 1,
    separacion_paneles_m: float = 0.0,
    desde_arriba: bool = False,
) -> list[tuple[float, float, int]]:
    """
    Bloques que entran en un tramo vertical: (y_inicio, y_fin, A).

    Completos primero; con lo que sobra, uno más corto si entran al
    menos `paneles_ancho_minimo` paneles en A. `desde_arriba` llena desde
    el final del tramo (el bloque queda pegado a un camino que está
    arriba) y deja lo que sobra abajo.
    """
    if desde_arriba:
        abajo = _llenar_tramo(
            inicio, fin, alto_bloque, lado_menor_m, separacion, paneles_ancho,
            paneles_ancho_minimo, separacion_paneles_m,
        )
        return [(inicio + fin - y1, inicio + fin - y0, a) for y0, y1, a in abajo]
    resultado = []
    y = inicio
    while y + alto_bloque <= fin + _EPS:
        resultado.append((y, y + alto_bloque, paneles_ancho))
        y += alto_bloque + separacion

    sobrante = fin - y
    a_corto = min(paneles_ancho - 1, paneles_que_entran(sobrante, lado_menor_m, separacion_paneles_m))
    if a_corto >= max(1, paneles_ancho_minimo):
        resultado.append((y, y + medida_fila(a_corto, lado_menor_m, separacion_paneles_m), a_corto))
    return resultado


def _distribuir(
    util: BaseGeometry,
    desfase: float,
    ancho_franja: float,
    paso_x: float,
    alto_bloque: float,
    lado_menor_m: float,
    separacion_y: float,
    paneles_ancho: int,
    paneles_ancho_minimo: int = 1,
    separacion_paneles_m: float = 0.0,
    *,
    columnas: Sequence[float] | None = None,
    guia: BaseGeometry | None = None,
    inversores_cada: int | None = None,
    paso_inversores_x: float | None = None,
) -> list[_BloqueLocal]:
    """
    Bloques del área útil, columna por columna.

    `columnas`: dónde empieza cada columna; sin ellas, una grilla desde
    el borde con el desfase dado. `guia`: caminos internos y de
    mantenimiento, a los que se pegan los bloques en cada columna.
    `inversores_cada`: en la grilla, después de cada tantas columnas el
    paso es `paso_inversores_x` (el pasillo de inversores).
    """
    minx, miny, maxx, maxy = util.bounds
    bloques: list[_BloqueLocal] = []

    if columnas is None:
        columnas = []
        x = minx + desfase
        while x + ancho_franja <= maxx + _EPS:
            columnas.append(x)
            if inversores_cada and paso_inversores_x and len(columnas) % inversores_cada == 0:
                x += paso_inversores_x
            else:
                x += paso_x

    for x in columnas:
        piezas_guia = []
        if guia is not None:
            franja = box(x + _EPS, miny - 1, x + ancho_franja - _EPS, maxy + 1)
            piezas_guia = [(p.bounds[1], p.bounds[3]) for p in _poligonos(franja.intersection(guia))]
        ultimo = -math.inf
        for inicio, fin in _tramos_libres(util, x, x + ancho_franja, miny, maxy):
            # Entre dos bloques de la columna siempre queda al menos el
            # pasillo, aunque los separe un camino más angosto que él.
            inicio = max(inicio, ultimo + separacion_y)
            encima = [arriba_guia for abajo_guia, arriba_guia in piezas_guia if abs(abajo_guia - fin) < _TOCA]
            abajo = any(abs(arriba_guia - inicio) < _TOCA for _, arriba_guia in piezas_guia)
            arriba = bool(encima)
            if arriba:
                # El tramo de arriba empieza en el borde superior del camino:
                # si el camino es más angosto que el pasillo, manda el pasillo.
                fin = min(fin, max(encima) - separacion_y)
            for y0, y1, a in _llenar_tramo(
                inicio,
                fin,
                alto_bloque,
                lado_menor_m,
                separacion_y,
                paneles_ancho,
                paneles_ancho_minimo,
                separacion_paneles_m,
                desde_arriba=arriba and not abajo,
            ):
                bloques.append(_BloqueLocal(x, y0, x + ancho_franja, y1, a))
                ultimo = max(ultimo, y1)

    return bloques


def _paralelo(dx: float, dy: float, largo: float) -> bool:
    """El borde (dx, dy) va en la dirección de las columnas (eje Y)."""
    return abs(dx) <= largo * math.sin(math.radians(TOLERANCIA_PARALELO_GRADOS))


def anclas_de_columnas(guia: BaseGeometry, largo_minimo: float) -> list[tuple[float, str]]:
    """
    Bordes de los caminos guía paralelos a las columnas, en el marco local.

    Cada ancla es (x, "fin") si el camino queda a la derecha del borde
    (las columnas de ese lado terminan en x) o (x, "inicio") si queda a la
    izquierda (empiezan en x). Los bordes más cortos que `largo_minimo`
    no anclan: son las puntas del camino, no sus lados. Si un camino
    tiene un solo lado que ancla, el otro se toma donde termina el camino.
    """
    anclas: set[tuple[float, str]] = set()
    for poligono in _poligonos(guia):
        propias: set[tuple[float, str]] = set()
        coords = list(poligono.exterior.coords)
        for (x0, y0), (x1, y1) in zip(coords, coords[1:]):
            largo = math.hypot(x1 - x0, y1 - y0)
            if largo < largo_minimo or not _paralelo(x1 - x0, y1 - y0, largo):
                continue
            x, y = (x0 + x1) / 2, (y0 + y1) / 2
            # Un borde casi paralelo (hasta 2°) se ancla en su punto más
            # alejado del camino, para que la columna no lo pise en ningún tramo.
            if poligono.contains(Point(x + 0.05, y)):
                propias.add((round(min(x0, x1), 6), "fin"))
            elif poligono.contains(Point(x - 0.05, y)):
                propias.add((round(max(x0, x1), 6), "inicio"))
        # Un camino con un solo borde largo (el otro achaflanado o muy
        # corto) ancla el otro lado donde termina el camino, para que las
        # columnas de ese lado no caigan encima de él (revisión del #116).
        tipos = {tipo for _, tipo in propias}
        minx, _, maxx, _ = poligono.bounds
        if tipos == {"fin"}:
            propias.add((round(maxx, 6), "inicio"))
        elif tipos == {"inicio"}:
            propias.add((round(minx, 6), "fin"))
        anclas |= propias
    return sorted(anclas)


def columnas_ancladas(
    anclas: Sequence[tuple[float, str]],
    minx: float,
    maxx: float,
    ancho_franja: float,
    paso_x: float,
) -> list[float]:
    """
    Dónde empieza cada columna para que las que tocan un camino guía
    queden pegadas a él.

    Entre dos anclas, las columnas salen del camino hacia afuera: desde
    una ancla "inicio" hacia la derecha, o desde una "fin" hacia la
    izquierda. Ningún tramo se salta (revisión de Esteban del #116): un
    camino con un borde corto (achaflanado o con un segmento chico) deja
    un ancla sin pareja, y antes se perdían todas las columnas de ese
    lado. Lo que queda entre los dos bordes de un mismo camino también se
    llena: si es más angosto que una columna no entra nada, y si es un
    camino ancho que no cruza todo el terreno, los tramos esquivan la
    parte que sí ocupa.

    Entre dos columnas siempre queda al menos el pasillo: si un camino es
    más angosto que el pasillo, las columnas de su derecha se corren hasta
    completarlo.
    """
    separacion = paso_x - ancho_franja
    candidatas: list[float] = []
    limites = [(-math.inf, None), *anclas, (math.inf, None)]
    fin_anterior = -math.inf
    for (a, tipo_a), (b, tipo_b) in zip(limites, limites[1:]):
        if tipo_a == "fin":
            fin_anterior = a
        if tipo_a == "inicio":
            a = max(a, fin_anterior + separacion)
        izquierda, derecha = max(a, minx), min(b, maxx)
        # Desde la izquierda si el tramo empieza en un camino (o detrás de
        # su borde izquierdo); desde la derecha si termina en uno.
        if tipo_a == "inicio" or (tipo_a == "fin" and tipo_b != "fin"):
            x = izquierda
            while x + ancho_franja <= derecha + _EPS:
                candidatas.append(x)
                x += paso_x
        else:
            x = derecha - ancho_franja
            while x >= izquierda - _EPS:
                candidatas.append(x)
                x -= paso_x
    # Dos tramos vecinos pueden dejar columnas más cerca que el pasillo
    # (las dos tocan la misma ancla): se queda la de la izquierda.
    columnas: list[float] = []
    for x in sorted(candidatas):
        if not columnas or x >= columnas[-1] + ancho_franja + separacion - _EPS:
            columnas.append(x)
    return columnas


def _recortar_a_capacidad(
    bloques: list[_BloqueLocal],
    paneles_necesarios: int,
    paneles_largo: int,
    lado_menor_m: float,
    paneles_ancho_minimo: int = 1,
    separacion_paneles_m: float = 0.0,
    guia: BaseGeometry | None = None,
) -> list[_BloqueLocal]:
    """
    Se queda con los bloques justos para la capacidad pedida.

    Con caminos guía (internos o de mantenimiento, ya recortados al
    terreno), el centro es el camino: primero los bloques más cercanos a
    él y, a igual distancia, los más cercanos a su centro. Así la planta
    queda a los dos lados del camino (revisión del 30 de noviembre).

    Elige primero los bloques completos (los de más paneles en A) y, entre
    ellos, los más cercanos al centro de la planta; después los demás, con
    el mismo criterio. Así la planta queda junta en el centro y los
    bloques cortos que sobran en las puntas del terreno solo entran si
    hacen falta (revisión del 21 de noviembre: con un terreno girado, el
    orden de izquierda a derecha llenaba primero la punta angosta con
    bloques no compactos y dejaba vacío el resto).

    El último bloque se acorta para no pasarse más de una fila de L, pero
    nunca por debajo del A mínimo ni de PANELES_ANCHO_MINIMO_RECORTE. Un
    candidato que ya nace más angosto que ese piso (un sobrante de tramo
    del paso de maximizar, sin relación con la capacidad pedida) se salta
    en vez de instalarlo: en cualquiera de los dos casos se prefieren unos
    paneles de más antes que una estructura de soporte independiente para
    un puñado de paneles, que no sería real aunque la cuenta cuadre.
    """
    piso = max(1, paneles_ancho_minimo, PANELES_ANCHO_MINIMO_RECORTE)
    candidatos = [b for b in bloques if b.paneles_ancho >= piso]
    if not candidatos:
        return []

    completo = max(b.paneles_ancho for b in candidatos)
    con_guia = guia is not None and not guia.is_empty
    if con_guia:
        centro = guia.centroid
        cx, cy = centro.x, centro.y
    else:
        peso = sum(b.paneles_ancho for b in candidatos)
        cx = sum((b.x0 + b.x1) / 2 * b.paneles_ancho for b in candidatos) / peso
        cy = sum((b.y0 + b.y1) / 2 * b.paneles_ancho for b in candidatos) / peso

    def prioridad(b: _BloqueLocal) -> tuple[bool, float, float, float, float]:
        distancia = math.hypot((b.x0 + b.x1) / 2 - cx, (b.y0 + b.y1) / 2 - cy)
        al_camino = box(b.x0, b.y0, b.x1, b.y1).distance(guia) if con_guia else 0.0
        # Redondeo al centímetro: dos bloques a la misma distancia se ordenan por posición
        return (b.paneles_ancho < completo, round(al_camino, 2), round(distancia, 2), b.x0, b.y0)

    resultado = []
    faltan = paneles_necesarios
    for b in sorted(candidatos, key=prioridad):
        if faltan <= 0:
            break
        paneles = paneles_largo * b.paneles_ancho
        if paneles <= faltan:
            resultado.append(b)
            faltan -= paneles
        else:
            a = max(math.ceil(faltan / paneles_largo), piso)
            alto = medida_fila(a, lado_menor_m, separacion_paneles_m)
            # Si el bloque está pegado a un camino por arriba, se acorta por abajo
            pegado_arriba = con_guia and box(b.x0, b.y1 - _TOCA, b.x1, b.y1).distance(guia) < _TOCA
            pegado_abajo = con_guia and box(b.x0, b.y0, b.x1, b.y0 + _TOCA).distance(guia) < _TOCA
            if pegado_arriba and not pegado_abajo:
                resultado.append(_BloqueLocal(b.x0, b.y1 - alto, b.x1, b.y1, a))
            else:
                resultado.append(_BloqueLocal(b.x0, b.y0, b.x1, b.y0 + alto, a))
            faltan = 0
    return resultado


def electrica_inversor(
    paneles: int,
    panel_voc: float | None,
    panel_vmp: float | None,
    inversor: InversorLayout,
) -> ElectricaInversor:
    """
    Strings y distribución por MPPT de un inversor, con los paneles de
    los bloques que tiene asignados.

    Se usa el string más largo permitido: menos strings, menos cableado
    y menos entradas de MPPT ocupadas. Los paneles que no completan un
    string se informan para que el instalador decida (acortar strings o
    quitar paneles).
    """
    vacio = dict(
        paneles_por_string_min=None,
        paneles_por_string_max=None,
        paneles_por_string=None,
        strings=None,
        paneles_sin_string=None,
        strings_por_mppt=None,
    )
    if paneles <= 0:
        return ElectricaInversor(**vacio, compatible=None, motivo="No tiene bloques asignados.")
    if not (inversor.vmax_v and inversor.vmin_v and panel_voc and panel_vmp):
        return ElectricaInversor(
            **vacio,
            compatible=None,
            motivo="Faltan Vmax y Vmin del inversor para calcular los strings.",
        )

    limites = limites_string(inversor.vmax_v, inversor.vmin_v, panel_voc, panel_vmp)
    if not limites.compatible:
        return ElectricaInversor(
            **{**vacio, "paneles_por_string_min": limites.paneles_min, "paneles_por_string_max": limites.paneles_max},
            compatible=False,
            motivo=limites.motivo,
        )

    por_string = limites.paneles_max
    strings = paneles // por_string
    sobrantes = paneles % por_string

    por_mppt = None
    compatible = True
    motivo = None
    if inversor.mppts:
        por_mppt = math.ceil(strings / inversor.mppts) if strings else 0
        if inversor.strings_por_mppt and por_mppt > inversor.strings_por_mppt:
            compatible = False
            admite = inversor.mppts * inversor.strings_por_mppt * por_string
            motivo = (
                f"Cada MPPT recibiría {por_mppt} strings y admite {inversor.strings_por_mppt}: "
                f"este inversor admite hasta {admite} paneles y tiene {paneles}. Agrega otro "
                f"inversor o pasa bloques a uno con menos carga."
            )

    return ElectricaInversor(
        paneles_por_string_min=limites.paneles_min,
        paneles_por_string_max=limites.paneles_max,
        paneles_por_string=por_string,
        strings=strings,
        paneles_sin_string=sobrantes,
        strings_por_mppt=por_mppt,
        compatible=compatible,
        motivo=motivo,
    )


# Asignación de bloques a inversores


# Bloques cuya esquina está a menos de esto a lo ancho son de la misma
# columna: en terrenos girados la misma columna puede diferir en milímetros
TOLERANCIA_COLUMNA_M = 0.05


def columnas_de_bloques(vertices: Sequence[list[list[float]]], angulo_norte: float = 0.0) -> list[list[int]]:
    """
    Índices de los bloques agrupados por columna, de oeste a este, y cada
    columna de sur a norte. Dos bloques son de la misma columna si sus
    esquinas suroeste están a menos de TOLERANCIA_COLUMNA_M a lo ancho.
    """
    theta = math.radians(angulo_norte)
    cos_t, sin_t = math.cos(theta), math.sin(theta)

    def posicion_local(i: int) -> tuple[float, float]:
        # Esquina suroeste llevada al marco con el norte hacia +Y
        x, y = vertices[i][3]
        return (x * cos_t - y * sin_t, y * cos_t + x * sin_t)

    columnas: list[list[int]] = []
    inicio_columna = 0.0
    for i in sorted(range(len(vertices)), key=lambda k: posicion_local(k)[0]):
        x = posicion_local(i)[0]
        if columnas and x - inicio_columna <= TOLERANCIA_COLUMNA_M:
            columnas[-1].append(i)
        else:
            columnas.append([i])
            inicio_columna = x
    for columna in columnas:
        columna.sort(key=lambda k: posicion_local(k)[1])
    return columnas


def columnas_enteras(vertices: Sequence[list[list[float]]], asignacion: Sequence[int], angulo_norte: float = 0.0) -> bool:
    """Si cada columna quedó con un solo inversor (para el texto del aviso de reparto)."""
    return all(len({asignacion[i] for i in columna}) == 1 for columna in columnas_de_bloques(vertices, angulo_norte))


def asignar_inversores(
    bloques: Sequence[tuple[list[list[float]], int]],
    potencias_kw: Sequence[float],
    angulo_norte: float = 0.0,
    potencia_panel_wp: float | None = None,
    relacion_maxima: float = RELACION_DC_AC_MAXIMA,
) -> list[int]:
    """
    A qué inversor va cada bloque: el número del inversor (0 = el primero).

    `bloques` son pares (vértices, paneles). Los bloques se recorren de
    oeste a este por columna y, dentro de cada columna, de sur a norte (el
    mismo orden en que el algoritmo los ubica), y se cortan en tramos
    seguidos. Así cada inversor recibe un sector compacto de la planta,
    que es lo que acorta el cableado.

    Cada inversor recibe paneles en proporción a su potencia: con dos
    iguales, mitad y mitad. El reparto exacto se aproxima: cada tramo va
    al inversor en cuyo corte cae su punto medio.

    Columnas enteras (Lenin, 23 de diciembre: cada inversor toma su franja
    de bloques y va en el pasillo junto a ella). Se reparten columnas
    enteras salvo que eso deje un inversor sin bloques o que, con la
    potencia del panel, deje más inversores fuera de 1 a `relacion_maxima`
    que el reparto por bloque (revisión de Esteban del #228). En esos casos
    se reparte por bloque, como antes.

    Si hay más inversores que bloques, alguno queda sin bloques; la
    pantalla lo avisa.
    """
    n = len(bloques)
    if n == 0:
        return []
    if len(potencias_kw) <= 1:
        return [0] * n

    columnas = columnas_de_bloques([v for v, _ in bloques], angulo_norte)

    total = sum(paneles for _, paneles in bloques)
    suma = sum(potencias_kw)
    cortes = list(accumulate(total * p / suma for p in potencias_kw[:-1]))

    def repartir(grupos: list[list[int]]) -> list[int]:
        asignacion = [0] * n
        acumulado = 0
        for grupo in grupos:
            paneles = sum(bloques[i][1] for i in grupo)
            inversor = bisect_left(cortes, acumulado + paneles / 2)
            for i in grupo:
                asignacion[i] = inversor
            acumulado += paneles
        return asignacion

    por_bloque = repartir([[i] for columna in columnas for i in columna])
    if len(columnas) < len(potencias_kw):
        return por_bloque
    por_columna = repartir(columnas)
    if len(set(por_columna)) < len(potencias_kw):
        return por_bloque

    if potencia_panel_wp:
        def fuera_de_rango(asignacion: list[int]) -> int:
            paneles = [0] * len(potencias_kw)
            for (_, p), k in zip(bloques, asignacion):
                paneles[k] += p
            return sum(
                1
                for p, kw in zip(paneles, potencias_kw)
                if not 1 <= round(p * potencia_panel_wp / 1000 / kw, 2) <= relacion_maxima
            )

        if fuera_de_rango(por_columna) > fuera_de_rango(por_bloque):
            return por_bloque
    return por_columna


# Aviso de reparto entre inversores


def _lista_es(numeros: list[int]) -> str:
    """[1] → "1", [1, 3] → "1 y 3", [1, 2, 4] → "1, 2 y 4"."""
    textos = [str(n) for n in numeros]
    return textos[0] if len(textos) == 1 else f"{', '.join(textos[:-1])} y {textos[-1]}"


def aviso_reparto(
    paneles_por_inversor: Sequence[int],
    potencias_kw: Sequence[float],
    potencia_panel_wp: float,
    relacion_maxima: float = RELACION_DC_AC_MAXIMA,
    por_columnas: bool = False,
) -> str | None:
    """
    Avisa cuando la planta completa tiene una relación DC/AC normal pero
    algún inversor queda fuera de 1 a `relacion_maxima` por cómo cayeron
    los bloques. Si la planta entera está fuera, ya lo avisa el análisis
    de inversores y aquí no se repite.

    No sugiere otro ancho de bloque: el que da un reparto parejo puede no
    entrar en el terreno o no ser compacto (caso de referencia: 10 × 21 deja
    420 paneles fuera). Lo decide el Gerente con la planta a la vista.
    """
    if len(potencias_kw) < 2 or not all(p > 0 for p in potencias_kw):
        return None
    kwp = [p * potencia_panel_wp / 1000 for p in paneles_por_inversor]
    planta = round(sum(kwp) / sum(potencias_kw), 2)
    if not 1 <= planta <= relacion_maxima:
        return None

    fuera: dict[float, list[int]] = {}
    for i, (k, p) in enumerate(zip(kwp, potencias_kw)):
        relacion = round(k / p, 2)
        if not 1 <= relacion <= relacion_maxima:
            fuera.setdefault(relacion, []).append(i + 1)
    if not fuera:
        return None

    partes = []
    for relacion, numeros in sorted(fuera.items(), reverse=True):
        if len(numeros) == 1:
            partes.append(f"el inversor {numeros[0]} queda en {numero_es(relacion, 2)}")
        else:
            partes.append(f"los inversores {_lista_es(numeros)} quedan en {numero_es(relacion, 2)}")
    return (
        f"{'Las columnas van enteras' if por_columnas else 'Los bloques van enteros'} a cada inversor: "
        f"{' y '.join(partes)} de relación DC/AC "
        f"(lo normal es de 1 a {numero_es(relacion_maxima, 1)})."
    )


# Agrupación por tipo


def _letra(indice: int) -> str:
    """0 → A, 25 → Z, 26 → AA. Más de 26 tipos es raro, pero no imposible."""
    letras = ""
    indice += 1
    while indice:
        indice, resto = divmod(indice - 1, 26)
        letras = chr(65 + resto) + letras
    return letras


def agrupar_por_tipo(bloques: list[Bloque]) -> tuple[list[Bloque], list[TipoBloque]]:
    """
    Agrupa los bloques idénticos y les asigna una letra.

    El tipo más repetido es "A": así el bloque principal de la planta
    siempre se llama igual que en los bocetos de HEXtructure.
    """
    conteo: dict[tuple[int, int], list[Bloque]] = {}
    for b in bloques:
        conteo.setdefault((b.paneles_largo, b.paneles_ancho), []).append(b)

    orden = sorted(conteo.items(), key=lambda item: (-len(item[1]), -item[0][1]))
    tipos = []
    letra_de: dict[tuple[int, int], str] = {}
    for i, ((l, a), grupo) in enumerate(orden):
        letra = _letra(i)
        letra_de[(l, a)] = letra
        tipos.append(
            TipoBloque(
                tipo=letra,
                paneles_largo=l,
                paneles_ancho=a,
                repeticiones=len(grupo),
                proporcion=grupo[0].proporcion,
                en_proporcion=grupo[0].en_proporcion,
            )
        )

    con_tipo = [
        Bloque(
            vertices=b.vertices,
            paneles_largo=b.paneles_largo,
            paneles_ancho=b.paneles_ancho,
            proporcion=b.proporcion,
            en_proporcion=b.en_proporcion,
            tipo=letra_de[(b.paneles_largo, b.paneles_ancho)],
        )
        for b in bloques
    ]
    return con_tipo, tipos


# Punto de entrada


ORIENTACIONES = ("norte", "terreno", "mejor")
# Lados más cortos que esta fracción del mayor no proponen una dirección:
# un quiebre de pocos metros no ordena los bloques.
LADO_MINIMO_FRACCION = 0.1
# Direcciones distintas que se prueban, de los lados más largos a los más
# cortos. Cada una son dos generaciones completas (filas a lo largo y de
# través del lado).
MAX_DIRECCIONES = 6


def _girar_180(angulo: float) -> float:
    """El mismo giro en [−90, 90): un bloque girado 180° es el mismo bloque."""
    return (angulo + 90) % 180 - 90


def angulos_del_terreno(terreno: Sequence[Sequence[float]]) -> list[float]:
    """
    Giros que alinean los bloques con el terreno, en grados en sentido
    horario desde +Y (la misma convención que `orientacion_norte`).

    Por cada dirección de lado (sin repetir las paralelas), las dos
    posiciones del bloque: las filas (A) a lo largo del lado o de través.
    En el caso de referencia las filas van de través a la franja; en otros terrenos, a lo
    largo: por eso se prueban las dos.
    """
    lados = []
    n = len(terreno)
    for i in range(n):
        (x0, y0), (x1, y1) = terreno[i][:2], terreno[(i + 1) % n][:2]
        largo = math.hypot(x1 - x0, y1 - y0)
        if largo > _EPS:
            lados.append((largo, math.degrees(math.atan2(x1 - x0, y1 - y0))))
    if not lados:
        return []
    mayor = max(largo for largo, _ in lados)
    angulos: list[float] = []
    direcciones = 0
    for largo, direccion in sorted(lados, reverse=True):
        if largo < LADO_MINIMO_FRACCION * mayor or direcciones >= MAX_DIRECCIONES:
            break
        nuevos = [_girar_180(direccion), _girar_180(direccion + 90)]
        if any(min(abs(a - b), 180 - abs(a - b)) < 0.5 for a in nuevos for b in angulos):
            continue
        angulos.extend(nuevos)
        direcciones += 1
    return [round(a, 6) for a in angulos]


def angulos_de_caminos(caminos: Sequence[Polygon]) -> list[float]:
    """Giros que ponen las columnas en la dirección de los caminos guía (las dos posiciones del bloque)."""
    angulos: list[float] = []
    for camino in caminos:
        for angulo in angulos_del_terreno(list(camino.exterior.coords)[:-1]):
            if all(min(abs(angulo - a), 180 - abs(angulo - a)) >= 0.5 for a in angulos):
                angulos.append(angulo)
    return angulos


def avisos_de_caminos(
    guias: Sequence[tuple[str, Polygon]],
    bloques: Sequence[_BloqueLocal],
    angulo: float,
    terreno: Polygon,
    largo_minimo: float,
    pasillo: float,
) -> list[str]:
    """
    Avisos de los caminos guía: inclinados respecto de los bloques (no
    pueden quedar pegados) o sin paneles a sus lados.
    """
    avisos = []
    cajas = [box(b.x0, b.y0, b.x1, b.y1) for b in bloques]
    for nombre, camino in guias:
        dentro = camino.intersection(terreno)
        if dentro.is_empty:
            continue
        local = rotate(camino, angulo, origin=(0, 0))
        alineado = False
        for poligono in _poligonos(local):
            coords = list(poligono.exterior.coords)
            for (x0, y0), (x1, y1) in zip(coords, coords[1:]):
                largo = math.hypot(x1 - x0, y1 - y0)
                if largo >= largo_minimo and (_paralelo(x1 - x0, y1 - y0, largo) or _paralelo(y1 - y0, x1 - x0, largo)):
                    alineado = True
        if not alineado:
            avisos.append(
                f"«{nombre}» va inclinado respecto de los bloques: no pueden quedar pegados a él. "
                f"Con «Alineado al terreno» los bloques siguen la dirección del camino."
            )
            continue
        local_dentro = rotate(dentro, angulo, origin=(0, 0))
        if cajas and min(c.distance(local_dentro) for c in cajas) > pasillo + 0.05:
            avisos.append(
                f"«{nombre}» no tiene paneles a sus lados: con la capacidad pedida, los bloques "
                f"quedan junto a los otros caminos internos o de mantenimiento."
            )
    return avisos


def _mejor_desfase(
    util_local: BaseGeometry,
    *,
    largo_planta: float,
    separacion_eo: float,
    ancho_bloque: float,
    lado_menor: float,
    separacion_ns: float,
    a_ideal: int,
    paneles_ancho_minimo: int,
    separacion_paneles_m: float,
    paneles_largo: int,
    guia: BaseGeometry | None = None,
    inversores_cada: int | None = None,
    pasillo_inversores: float | None = None,
) -> tuple[list[_BloqueLocal], tuple[int, int]]:
    """
    El desfase de la primera franja que ubica más paneles, en el marco ya
    girado. Si un camino guía corre a lo largo de las columnas, las
    columnas se anclan a sus bordes y no se busca desfase.
    """
    paso_x = largo_planta + separacion_eo
    paso_inversores_x = largo_planta + pasillo_inversores if pasillo_inversores is not None else None
    anclas = anclas_de_columnas(guia, largo_planta) if guia is not None else []
    columnas = None
    if anclas:
        minx, _, maxx, _ = util_local.bounds
        columnas = columnas_ancladas(anclas, minx, maxx, largo_planta, paso_x)
    mejor: list[_BloqueLocal] = []
    mejor_clave = (0, 0)
    for k in range(1 if anclas else DESFASES):
        candidatos = _distribuir(
            util_local,
            desfase=paso_x * k / DESFASES,
            ancho_franja=largo_planta,
            paso_x=paso_x,
            alto_bloque=ancho_bloque,
            lado_menor_m=lado_menor,
            separacion_y=separacion_ns,
            paneles_ancho=a_ideal,
            paneles_ancho_minimo=paneles_ancho_minimo,
            separacion_paneles_m=separacion_paneles_m,
            columnas=columnas,
            guia=guia,
            inversores_cada=inversores_cada,
            paso_inversores_x=paso_inversores_x,
        )
        paneles = sum(paneles_largo * b.paneles_ancho for b in candidatos)
        cortos = sum(1 for b in candidatos if b.paneles_ancho != a_ideal)
        # Más paneles primero; a igualdad, menos bloques fuera de medida.
        clave = (paneles, -cortos)
        if paneles and (not mejor or clave > mejor_clave):
            mejor, mejor_clave = candidatos, clave
    return mejor, mejor_clave


def generar_layout(
    terreno: list[list[float]],
    caminos: list[list[list[float]]],
    panel: PanelLayout,
    parametros: ParametrosLayout,
    *,
    orientacion_norte: float | None = None,
    latitud: float | None = None,
    orientacion_bloques: str = "norte",
    caminos_guia: Sequence[bool] | None = None,
    nombres_caminos: Sequence[str | None] | None = None,
) -> ResultadoLayout:
    """
    `caminos_guia`: por cada camino, si es interno o de mantenimiento (los
    bloques se pegan a él) o de acceso (solo se esquiva). Sin la lista,
    todos se esquivan, como antes. `nombres_caminos` es para los avisos.

    `orientacion_bloques`: "norte" (filas de norte a sur), "terreno"
    (alineados con el lado del terreno que más paneles ubica) o "mejor"
    (la de las dos que más paneles ubica; empate: el terreno, como en los
    planos de HEXtructure. Revisión del 6 de diciembre: la pantalla ya no
    pide elegir). El resultado dice la que se usó: si se pidió "terreno" y
    así no entra ningún bloque, se usa el norte y se avisa.

    `latitud` ya no cambia el layout (se quitó la sombra en el #109); se
    acepta para no romper a quien todavía la pase.
    """
    if orientacion_bloques not in ORIENTACIONES:
        raise LayoutImposible("La orientación de los bloques debe ser norte, terreno o mejor.")
    if parametros.paneles_largo < 2 or parametros.paneles_largo % 2:
        raise LayoutImposible("L debe ser un número par mayor o igual a 2.")
    if parametros.paneles_ancho_minimo < 1:
        raise LayoutImposible("El A mínimo debe ser al menos 1.")
    if parametros.paneles_ancho is not None and parametros.paneles_ancho < 1:
        raise LayoutImposible("A debe ser al menos 1.")
    if parametros.separacion_largo_m < 0 or parametros.separacion_ancho_m < 0:
        raise LayoutImposible("La separación entre paneles no puede ser negativa.")

    advertencias: list[str] = []

    lado_mayor = max(panel.largo_mm, panel.ancho_mm) / 1000
    lado_menor = min(panel.largo_mm, panel.ancho_mm) / 1000
    L = parametros.paneles_largo
    beta = math.radians(panel.angulo_montaje)

    # Dimensiones del bloque
    sep_largo = parametros.separacion_largo_m
    sep_ancho = parametros.separacion_ancho_m
    a_ideal = parametros.paneles_ancho or paneles_ancho_ideal(L)
    if parametros.paneles_ancho_minimo > a_ideal:
        raise LayoutImposible(
            f"El A mínimo ({parametros.paneles_ancho_minimo}) supera el A del bloque "
            f"({a_ideal}): no se generaría ningún bloque. Usa un A mínimo de {a_ideal} o menos."
        )
    largo_nominal = medida_fila(L, lado_mayor, sep_largo)
    ancho_bloque = medida_fila(a_ideal, lado_menor, sep_ancho)
    # En planta, la pendiente acorta el largo: es lo que ocupa en el suelo.
    largo_planta = largo_nominal * math.cos(beta)

    # Separaciones
    # Solo los pasillos: la sombra entre bloques se dejó de calcular
    # (revisión del 25 de noviembre). Con la estructura a 7,5° y el sol de
    # Ecuador no cambiaba nada, y el cliente no la usa.
    separacion_ns = parametros.pasillo_norte_sur_m
    separacion_eo = parametros.pasillo_este_oeste_m

    # Área útil, rotada con el norte hacia +Y
    poligono_terreno = Polygon(terreno)
    util = poligono_terreno
    if caminos:
        util = poligono_terreno.difference(unary_union([Polygon(c) for c in caminos]))
    util = util.buffer(0)
    area_util = util.area

    # Caminos internos y de mantenimiento: los bloques se pegan a ellos
    guias = [
        (nombre or f"Camino {i + 1}", Polygon(c).buffer(0))
        for i, (c, es_guia, nombre) in enumerate(
            zip(caminos, caminos_guia or [False] * len(caminos), nombres_caminos or [None] * len(caminos))
        )
        if es_guia
    ]
    guia = unary_union([g for _, g in guias]) if guias else None

    # Sin orientación, el norte es la parte superior del plano. Desde el 1 de
    # diciembre el Paso 1 arranca en 0° y no se avisa: el aviso salía en
    # terrenos dibujados en el mapa, donde el norte ya está arriba.
    angulo_norte = orientacion_norte or 0.0
    medidas = {
        "largo_planta": largo_planta,
        "separacion_eo": separacion_eo,
        "ancho_bloque": ancho_bloque,
        "lado_menor": lado_menor,
        "separacion_ns": separacion_ns,
        "a_ideal": a_ideal,
        "paneles_ancho_minimo": parametros.paneles_ancho_minimo,
        "separacion_paneles_m": sep_ancho,
        "paneles_largo": L,
        "inversores_cada": parametros.pasillo_inversores_cada,
        "pasillo_inversores": parametros.pasillo_inversores_m if parametros.pasillo_inversores_cada else None,
    }

    def probar(giro: float) -> tuple[list[_BloqueLocal], tuple[int, int]]:
        # Norte (o el giro) a θ° en sentido horario desde +Y; girar θ°
        # antihorario lo lleva a +Y. Al final se deshace con −θ.
        guia_local = rotate(guia, giro, origin=(0, 0)) if guia is not None else None
        return _mejor_desfase(rotate(util, giro, origin=(0, 0)), guia=guia_local, **medidas)

    # Las dos orientaciones: norte y alineada al terreno
    bloques_norte, clave_norte = probar(angulo_norte)

    def mejor_giro(giros: Sequence[float]) -> tuple[tuple[int, int, float], float, list[_BloqueLocal]] | None:
        elegido = None
        for giro in giros:
            bloques_giro, clave_giro = probar(giro)
            if not bloques_giro:
                continue
            # Más paneles, menos bloques fuera de medida y, a igualdad, el giro
            # más cercano al norte.
            clave = (clave_giro[0], clave_giro[1], -abs(_girar_180(giro - angulo_norte)))
            if elegido is None or clave > elegido[0]:
                elegido = (clave, giro, bloques_giro)
        return elegido

    # Con caminos guía, alinear con el terreno es alinear con esos caminos:
    # es la única forma de que los bloques queden pegados a ellos.
    terreno_elegido = mejor_giro(angulos_de_caminos([g for _, g in guias])) if guias else None
    if terreno_elegido is None:
        terreno_elegido = mejor_giro(angulos_del_terreno(terreno))
    paneles_norte = clave_norte[0]
    paneles_terreno = terreno_elegido[0][0] if terreno_elegido else 0

    if orientacion_bloques == "mejor":
        orientacion_usada = "terreno" if terreno_elegido is not None and paneles_terreno >= paneles_norte else "norte"
    else:
        orientacion_usada = "terreno" if orientacion_bloques == "terreno" and terreno_elegido is not None else "norte"
    if orientacion_bloques == "terreno" and terreno_elegido is None:
        # Revisión del #107: no cambiar en silencio lo que se pidió
        advertencias.append(
            "Se pidió alinear los bloques con el terreno, pero así no entra ningún bloque. "
            "Se alinearon con el norte."
        )
    # La comparación entre orientaciones no va en los avisos (revisión del 1
    # de diciembre: repetía lo que dice la pantalla bajo el selector). Las
    # cuentas siguen en el resultado (paneles_norte y paneles_terreno).
    if orientacion_usada == "terreno":
        angulo, mejor = terreno_elegido[1], terreno_elegido[2]
    else:
        angulo, mejor = angulo_norte, bloques_norte

    if not mejor:
        sugerencia = (
            f" Alineando los bloques con el terreno sí entran {paneles_terreno} paneles."
            if orientacion_bloques == "norte" and paneles_terreno
            else ""
        )
        raise LayoutImposible(
            f"No entra ningún bloque de {L} paneles de largo en el área útil: visto desde arriba, "
            f"cada bloque mide {numero_es(largo_planta, 2)} m. Prueba con un L menor o un pasillo "
            f"más angosto.{sugerencia}"
        )

    # Capacidad deseada
    total_maximo = sum(L * b.paneles_ancho for b in mejor)
    maxima_kwp = total_maximo * panel.potencia_wp / 1000
    capacidad = None
    if parametros.capacidad_deseada_kwp:
        necesarios = math.ceil(parametros.capacidad_deseada_kwp * 1000 / panel.potencia_wp - _EPS)
        cabe = necesarios <= total_maximo
        if cabe:
            guia_recortada = None
            if guia is not None:
                guia_recortada = rotate(guia.intersection(poligono_terreno), angulo, origin=(0, 0))
            mejor = _recortar_a_capacidad(
                mejor, necesarios, L, lado_menor, parametros.paneles_ancho_minimo, sep_ancho, guia_recortada
            )
        else:
            advertencias.append(
                f"Los {_numero(parametros.capacidad_deseada_kwp)} kWp pedidos no entran en el terreno. "
                f"Con estos datos, lo máximo es {_numero(maxima_kwp)} kWp."
            )
        instalada = sum(L * b.paneles_ancho for b in mejor) * panel.potencia_wp / 1000
        capacidad = Capacidad(
            deseada_kwp=parametros.capacidad_deseada_kwp,
            paneles_necesarios=necesarios,
            cabe=cabe,
            maxima_kwp=round(maxima_kwp, 2),
            instalada_kwp=round(instalada, 2),
            remanente_kwp=round(maxima_kwp - instalada, 2),
        )

    advertencias.extend(
        avisos_de_caminos(guias, mejor, angulo, poligono_terreno, largo_planta, max(separacion_eo, separacion_ns))
    )
    if (
        parametros.pasillo_inversores_cada
        and guia is not None
        and anclas_de_columnas(rotate(guia, angulo, origin=(0, 0)), largo_planta)
    ):
        # Solo cuando un camino corre a lo largo de las columnas: entonces se
        # pegan a él y no siguen una grilla fija. Un camino atravesado no
        # ancla columnas y el pasillo de inversores sí se pone (revisión de
        # Esteban del #202).
        advertencias.append(
            "Con caminos internos o de mantenimiento no se agrega el pasillo de inversores: "
            "los bloques se acomodan a los caminos. Dibuja el pasillo como un camino si lo necesitas."
        )

    # Volver a coordenadas del terreno
    bloques = []
    for b in mejor:
        esquinas = vertices_de(rotate(box(b.x0, b.y0, b.x1, b.y1), -angulo, origin=(0, 0)))
        prop = proporcion_bloque(L, b.paneles_ancho)
        bloques.append(
            Bloque(
                vertices=esquinas,
                paneles_largo=L,
                paneles_ancho=b.paneles_ancho,
                proporcion=round(prop, 3),
                en_proporcion=cumple_proporcion(prop, parametros.tolerancia_proporcion),
            )
        )

    bloques, tipos = agrupar_por_tipo(bloques)
    total = sum(b.paneles for b in bloques)

    # Si los bloques son compactos ya lo dice cada tipo (`en_proporcion`): no
    # se repite en los avisos (revisión del 6 de diciembre).
    compacto = cumple_proporcion(proporcion_bloque(L, a_ideal), parametros.tolerancia_proporcion)

    return ResultadoLayout(
        bloques=bloques,
        tipos=tipos,
        total_paneles=total,
        potencia_kwp=round(total * panel.potencia_wp / 1000, 2),
        paneles_ancho_ideal=a_ideal,
        largo_bloque_m=round(largo_planta, 3),
        ancho_bloque_m=round(ancho_bloque, 3),
        separacion_este_oeste_m=round(separacion_eo, 3),
        separacion_norte_sur_m=round(separacion_ns, 3),
        area_util_m2=round(area_util, 2),
        area_ocupada_m2=round(sum(Polygon(b.vertices).area for b in bloques), 2),
        capacidad=capacidad,
        advertencias=advertencias,
        angulo_norte=angulo,
        lado_menor_m=lado_menor,
        separacion_largo_m=sep_largo,
        separacion_ancho_m=sep_ancho,
        bloque_compacto=compacto,
        orientacion_bloques=orientacion_usada,
        paneles_norte=paneles_norte,
        paneles_terreno=paneles_terreno,
    )


# Edición manual (SQ-64)

# Penetración que se tolera: 5 mm. Un bloque puede asomarse hasta eso
# fuera del terreno, sobre un camino o sobre otro bloque sin que cuente
# como error. Absorbe el redondeo de las coordenadas al milímetro.
#
# Es una medida de profundidad y no de área a propósito: dos bloques que
# se rozan 0,5 mm a lo largo de 27 m suman 0,0135 m², y una tolerancia
# por área los rechazaría por puro redondeo.
#
# La misma regla está en frontend/src/utils/edicionLayout.ts, para que
# la pantalla marque exactamente lo que el backend va a rechazar.
TOLERANCIA_PENETRACION_M = 0.005


class EdicionInvalida(ValueError):
    """La edición deja un bloque en una posición imposible de construir."""


def validar_bloques(
    terreno: list[list[float]],
    caminos: list[list[list[float]]],
    bloques: list[Polygon],
    pasillo_m: float,
    angulo_norte: float = 0.0,
) -> list[str]:
    """
    Comprueba que los bloques editados se puedan construir.

    Bloquea (lanza `EdicionInvalida`) lo que no tiene arreglo en obra:
    un bloque fuera del terreno, sobre un camino o encima de otro. Lo
    que es mala práctica pero posible (un pasillo más angosto que el
    configurado) solo se devuelve como advertencia.

    Un bloque editado a mano se puede mover a cualquier posición, no solo
    a lo largo de una franja o de una fila, así que `pasillo_m` no
    distingue este-oeste de norte-sur: quien llama pasa el menor de los
    dos pasillos configurados, para advertir si algún par queda más
    cerca de lo que el pasillo más angosto permitiría.

    Todo se evalúa en el marco local (norte hacia +Y), donde los bloques
    son rectángulos alineados a los ejes. Cada bloque se achica la
    tolerancia por lado: si aun así toca el borde, un camino u otro
    bloque, se mete más de 5 mm.

    Los bloques se numeran desde 1 en el orden recibido, que es el orden
    en que la pantalla los lista.
    """
    t = TOLERANCIA_PENETRACION_M
    a_local = lambda g: rotate(g, angulo_norte, origin=(0, 0))  # noqa: E731

    cajas = [a_local(b).bounds for b in bloques]  # (x0, y0, x1, y1)
    reducidos = [box(x0 + t, y0 + t, x1 - t, y1 - t) for x0, y0, x1, y1 in cajas]

    terreno_local = a_local(Polygon(terreno))
    for i, r in enumerate(reducidos, start=1):
        if not terreno_local.contains(r):
            raise EdicionInvalida(f"El bloque {i} se sale del terreno.")

    if caminos:
        caminos_local = unary_union([a_local(Polygon(c)) for c in caminos])
        for i, r in enumerate(reducidos, start=1):
            if r.intersects(caminos_local):
                raise EdicionInvalida(f"El bloque {i} queda sobre un camino.")

    # Índice espacial: con miles de bloques, comparar todos contra todos
    # serían millones de comparaciones. El bloque achicado contra el otro
    # entero: se tocan solo si se meten más de t uno en otro.
    bloques_locales = [box(*c) for c in cajas]
    arbol = STRtree(bloques_locales)
    pares = arbol.query(reducidos, predicate="intersects")
    conflictos = sorted({(min(i, j), max(i, j)) for i, j in zip(*pares) if i != j})
    if conflictos:
        i, j = conflictos[0]
        raise EdicionInvalida(f"Los bloques {i + 1} y {j + 1} se superponen.")

    advertencias = []
    if pasillo_m > 0:
        # 1 cm de margen para no avisar por diferencias de redondeo
        cercanos = arbol.query(bloques_locales, predicate="dwithin", distance=pasillo_m - 0.01)
        pares = sum(1 for i, j in zip(*cercanos) if i < j)
        if pares:
            advertencias.append(
                f"{'1 par de bloques queda' if pares == 1 else f'{pares} pares de bloques quedan'} "
                f"a menos de {_numero(pasillo_m, 2)} m, el pasillo configurado. Se puede construir, "
                f"pero dificulta el mantenimiento."
            )
    return advertencias
