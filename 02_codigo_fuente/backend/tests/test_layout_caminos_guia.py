"""
Caminos internos y de mantenimiento — RF-01 y RF-03.

Revisión de Joseph del 30 de noviembre: dibujó un camino de mantenimiento
entre los paneles y, al volver a generar, los bloques se fueron a otro lado
y el camino quedó sin paneles. Un camino interno o de mantenimiento es un
pasillo dentro de la planta: los bloques se pegan a sus dos lados y, con
una capacidad pedida, se eligen alrededor de él. El de acceso solo se
esquiva, como antes.
"""

import math
import random

import pytest
from shapely.geometry import LineString, Polygon

from app.services.calculo_layout import (
    LayoutImposible,
    PanelLayout,
    ParametrosLayout,
    anclas_de_columnas,
    columnas_ancladas,
    generar_layout,
)
from tests.test_layout import rectangulo
from tests.test_layout_orientacion_bloques import PARAMETROS, _girado, api, proyecto  # noqa: F401

# Panel de 700 Wp como en la prueba de Joseph: 200 kWp son 286 paneles, 6 bloques de 4 × 12
PANEL_700 = PanelLayout(largo_mm=2384, ancho_mm=1303, potencia_wp=700, angulo_montaje=7.5)
PARAMETROS_200 = ParametrosLayout(paneles_largo=4, pasillo_este_oeste_m=2, pasillo_norte_sur_m=2, capacidad_deseada_kwp=200)
TOCA = 0.01


def _camino(eje: list[list[float]], ancho: float = 4) -> list[list[float]]:
    """El camino como se guarda: el polígono que rodea el eje, con esquinas en punta."""
    poligono = LineString(eje).buffer(ancho / 2, cap_style=2, join_style=2)
    return [[round(x, 3), round(y, 3)] for x, y in list(poligono.exterior.coords)[:-1]]


def _girar_puntos(puntos: list[list[float]], grados: float) -> list[list[float]]:
    """Puntos girados `grados` en sentido antihorario alrededor del origen."""
    t = math.radians(grados)
    return [[x * math.cos(t) - y * math.sin(t), x * math.sin(t) + y * math.cos(t)] for x, y in puntos]


def _lado(eje: list[list[float]], bloque: list[list[float]]) -> int:
    """+1 o −1 según de qué lado del eje (recto) queda el centro del bloque."""
    (x0, y0), (x1, y1) = eje[0], eje[-1]
    cx, cy = Polygon(bloque).centroid.coords[0]
    return 1 if (x1 - x0) * (cy - y0) - (y1 - y0) * (cx - x0) > 0 else -1


# Terreno de 80 × 75 m girado 40°, como la plaza de la prueba, con un camino
# de mantenimiento de 4 m por el medio, paralelo a un lado, que sale del terreno.
TERRENO_GIRADO = _girado(rectangulo(80, 75), 40)
EJE = _girar_puntos([[40, -5], [40, 80]], 40)
CAMINO = _camino(EJE)


# ─── El caso de la prueba ──────────────────────────────────────────


def test_con_200_kwp_los_bloques_quedan_pegados_a_los_dos_lados_del_camino():
    r = generar_layout(
        TERRENO_GIRADO, [CAMINO], PANEL_700, PARAMETROS_200,
        orientacion_norte=0, orientacion_bloques="terreno", caminos_guia=[True], nombres_caminos=["Camino 2"],
    )
    assert r.total_paneles == 288 and len(r.bloques) == 6
    camino = Polygon(CAMINO)
    assert all(Polygon(b.vertices).distance(camino) < TOCA for b in r.bloques)
    lados = [_lado(EJE, b.vertices) for b in r.bloques]
    assert lados.count(1) == lados.count(-1) == 3
    assert not any("Camino 2" in a for a in r.advertencias)


def test_volver_a_generar_da_los_mismos_bloques():
    def generar():
        return generar_layout(
            TERRENO_GIRADO, [CAMINO], PANEL_700, PARAMETROS_200,
            orientacion_norte=0, orientacion_bloques="terreno", caminos_guia=[True],
        )

    assert [b.vertices for b in generar().bloques] == [b.vertices for b in generar().bloques]


def test_un_camino_de_acceso_solo_se_esquiva_como_antes():
    con_tipo = generar_layout(
        TERRENO_GIRADO, [CAMINO], PANEL_700, PARAMETROS_200,
        orientacion_norte=0, orientacion_bloques="terreno", caminos_guia=[False],
    )
    sin_tipo = generar_layout(TERRENO_GIRADO, [CAMINO], PANEL_700, PARAMETROS_200, orientacion_norte=0, orientacion_bloques="terreno")
    assert [b.vertices for b in con_tipo.bloques] == [b.vertices for b in sin_tipo.bloques]
    # Los bloques no se eligen alrededor del camino de acceso
    camino = Polygon(CAMINO)
    assert not all(Polygon(b.vertices).distance(camino) < TOCA for b in con_tipo.bloques)


def test_al_norte_con_un_camino_inclinado_se_avisa():
    r = generar_layout(
        TERRENO_GIRADO, [CAMINO], PANEL_700, PARAMETROS_200,
        orientacion_norte=0, orientacion_bloques="norte", caminos_guia=[True], nombres_caminos=["Camino 2"],
    )
    assert any(a.startswith("«Camino 2» va inclinado respecto de los bloques") for a in r.advertencias)


def test_un_camino_en_l_tambien_queda_rodeado():
    eje = _girar_puntos([[85, 20], [40, 20], [40, 60]], 40)
    camino = _camino(eje)
    r = generar_layout(
        TERRENO_GIRADO, [camino], PANEL_700, PARAMETROS_200,
        orientacion_norte=0, orientacion_bloques="terreno", caminos_guia=[True],
    )
    assert len(r.bloques) == 6
    assert all(Polygon(b.vertices).distance(Polygon(camino)) < TOCA for b in r.bloques)


# ─── Columnas y tramos pegados al camino ───────────────────────────


def test_un_camino_de_traves_tiene_bloques_pegados_arriba_y_abajo():
    """Camino de este a oeste en un rectángulo al norte: corta las columnas."""
    camino = _camino([[-5, 40], [105, 40]])
    r = generar_layout(
        rectangulo(100, 80), [camino], PANEL_700,
        ParametrosLayout(paneles_largo=4, pasillo_este_oeste_m=2, pasillo_norte_sur_m=2),
        orientacion_norte=0, caminos_guia=[True],
    )
    abajo = [b for b in r.bloques if max(y for _, y in b.vertices) <= 38 + TOCA]
    arriba = [b for b in r.bloques if min(y for _, y in b.vertices) >= 42 - TOCA]
    assert abajo and arriba
    assert all(abs(max(y for _, y in b.vertices) - 38) < TOCA for b in abajo if max(y for _, y in b.vertices) > 30)
    assert all(abs(min(y for _, y in b.vertices) - 42) < TOCA for b in arriba if min(y for _, y in b.vertices) < 50)


def test_columnas_ancladas_a_los_dos_bordes_de_un_camino():
    # Camino entre x = 40 y x = 44; columnas de 9 m con pasillo de 2 m
    columnas = columnas_ancladas([(40, "fin"), (44, "inicio")], 0, 100, 9, 11)
    assert 31 in columnas and 44 in columnas
    assert all(c + 9 <= 40 or c >= 44 for c in columnas)
    # A la izquierda salen del camino hacia afuera; a la derecha, igual
    assert [c for c in columnas if c < 40] == [9, 20, 31]
    assert [c for c in columnas if c >= 44] == [44, 55, 66, 77, 88]


def test_un_camino_mas_angosto_que_el_pasillo_respeta_el_pasillo():
    # Camino de 1 m entre x = 40 y x = 41, pasillo de 2 m
    columnas = columnas_ancladas([(40, "fin"), (41, "inicio")], 0, 100, 9, 11)
    assert 31 in columnas and 42 in columnas and 41 not in columnas


# ─── Revisión de Esteban del #116: no perder terreno ───────────────

PANEL_580 = PanelLayout(largo_mm=2278, ancho_mm=1134, potencia_wp=580, angulo_montaje=7.5)
PARAMETROS_MAXIMO = ParametrosLayout(paneles_largo=4, pasillo_este_oeste_m=2, pasillo_norte_sur_m=2)
# Camino de 4 m con un borde de 60 m (x = 38) y el otro achaflanado, de 5 m
ACHAFLANADO = [[38, -1], [42, -1], [42, 4], [38, 61]]


def test_un_camino_con_un_solo_borde_largo_no_pierde_el_otro_lado():
    """El repro de Esteban: antes salían 12 bloques (564 paneles) y se perdía todo desde x = 38."""
    acceso = generar_layout(rectangulo(100, 60), [ACHAFLANADO], PANEL_580, PARAMETROS_MAXIMO, orientacion_norte=0, caminos_guia=[False])
    guia = generar_layout(rectangulo(100, 60), [ACHAFLANADO], PANEL_580, PARAMETROS_MAXIMO, orientacion_norte=0, caminos_guia=[True])
    assert guia.total_paneles >= acceso.total_paneles == 1504
    izquierda = [b for b in guia.bloques if max(x for x, _ in b.vertices) <= 38 + TOCA]
    derecha = [b for b in guia.bloques if min(x for x, _ in b.vertices) >= 42 - TOCA]
    assert len(izquierda) + len(derecha) == len(guia.bloques)
    # Pegados a los dos lados: la columna izquierda termina en 38 y la derecha empieza en 42
    assert any(abs(max(x for x, _ in b.vertices) - 38) < TOCA for b in izquierda)
    assert any(abs(min(x for x, _ in b.vertices) - 42) < TOCA for b in derecha)


def test_el_lado_corto_se_ancla_donde_termina_el_camino():
    assert anclas_de_columnas(Polygon(ACHAFLANADO), 9) == [(38, "fin"), (42, "inicio")]


def test_un_ancla_sin_pareja_no_deja_un_lado_sin_columnas():
    assert [c for c in columnas_ancladas([(38, "fin")], 0, 100, 9, 11) if c >= 38]
    assert [c for c in columnas_ancladas([(42, "inicio")], 0, 100, 9, 11) if c < 42]


def test_un_camino_casi_paralelo_no_deja_la_columna_vacia():
    """
    Un borde inclinado 1,5° se ancla en su punto más alejado: la columna de
    al lado no lo pisa y tiene bloques en casi toda la altura. Anclado a la
    mitad del borde, la columna lo pisaba en la mitad de abajo y quedaba vacía.
    """
    camino = _camino([[20, -5], [23.7, 140]])
    guia = generar_layout(rectangulo(80, 135), [camino], PANEL_700, PARAMETROS_MAXIMO, orientacion_norte=0, caminos_guia=[True])
    pegada = [b for b in guia.bloques if abs(max(x for x, _ in b.vertices) - min(x for x, _ in Polygon(camino).exterior.coords)) < TOCA]
    altura = sum(max(y for _, y in b.vertices) - min(y for _, y in b.vertices) for b in pegada)
    assert altura >= 0.7 * 135


def test_sin_paneles_junto_a_un_camino_se_avisa():
    # Dos caminos de mantenimiento en los extremos y solo 6 bloques: uno queda solo
    caminos = [_camino([[15, -5], [15, 205]]), _camino([[185, -5], [185, 205]])]
    r = generar_layout(
        rectangulo(200, 200), caminos, PANEL_700, PARAMETROS_200,
        orientacion_norte=0, caminos_guia=[True, True], nombres_caminos=["Camino 1", "Camino 2"],
    )
    avisos = [a for a in r.advertencias if "no tiene paneles a sus lados" in a]
    assert len(avisos) == 1


# ─── Ningún bloque se monta, se sale o queda más cerca que el pasillo ──


@pytest.mark.parametrize("semilla", range(20))
def test_terrenos_y_caminos_al_azar_dan_bloques_validos(semilla):
    azar = random.Random(semilla)
    ancho, alto, giro = azar.uniform(40, 140), azar.uniform(40, 140), azar.uniform(0, 90)
    terreno = _girado(rectangulo(ancho, alto), giro)
    caminos, guias = [], []
    for _ in range(azar.randint(1, 3)):
        if azar.random() < 0.5:
            eje = [[azar.uniform(0, ancho), -5], [azar.uniform(0, ancho), alto + 5]]
        else:
            eje = [[-5, azar.uniform(0, alto)], [ancho + 5, azar.uniform(0, alto)]]
        caminos.append(_camino(_girar_puntos(eje, giro), azar.uniform(1, 6)))
        guias.append(azar.random() < 0.7)
    pasillo_eo, pasillo_ns = azar.choice([0, 1, 2, 3]), azar.choice([0, 1, 2, 3])
    parametros = ParametrosLayout(
        paneles_largo=azar.choice([2, 4, 6]),
        pasillo_este_oeste_m=pasillo_eo,
        pasillo_norte_sur_m=pasillo_ns,
        capacidad_deseada_kwp=azar.choice([None, 50, 200]),
    )
    orientacion = azar.choice(["norte", "terreno"])
    try:
        r = generar_layout(
            terreno, caminos, PANEL_700, parametros,
            orientacion_norte=0, orientacion_bloques=orientacion, caminos_guia=guias,
        )
    except LayoutImposible:
        return
    # Pegarse a los caminos no puede costar más de un cuarto de los paneles
    # que entran esquivándolos (revisión de Esteban: antes se perdía medio terreno)
    if parametros.capacidad_deseada_kwp is None:
        esquivando = generar_layout(terreno, caminos, PANEL_700, parametros, orientacion_norte=0, orientacion_bloques=orientacion)
        assert r.total_paneles >= 0.75 * esquivando.total_paneles
    # Los vértices se redondean al mm: se achica cada bloque 2 mm
    bloques = [Polygon(b.vertices).buffer(-0.002, join_style=2) for b in r.bloques]
    terreno_p = Polygon(terreno)
    caminos_p = [Polygon(c) for c in caminos]
    for i, b in enumerate(bloques):
        assert terreno_p.contains(b)
        assert not any(b.intersects(c) for c in caminos_p)
        for otro in bloques[i + 1:]:
            assert b.distance(otro) >= min(pasillo_eo, pasillo_ns) - 0.005


# ─── Por la API ────────────────────────────────────────────────────


def test_api_un_camino_de_mantenimiento_queda_rodeado(api, proyecto):  # noqa: F811
    pid, h = proyecto
    eje = _girar_puntos([[50, -5], [50, 65]], 30)
    camino = {"nombre": "Mantenimiento", "tipo": "mantenimiento", "vertices": _camino(eje)}
    assert api.post(f"/api/proyectos/{pid}/terreno/caminos", headers=h, json=camino).status_code == 201

    r = api.post(
        f"/api/proyectos/{pid}/layout",
        headers=h,
        json={**PARAMETROS, "orientacion_bloques": "terreno", "capacidad_deseada_kwp": 50},
    )
    assert r.status_code == 200, r.text
    poligono = Polygon(camino["vertices"])
    assert all(Polygon(b["vertices"]).distance(poligono) < TOCA for b in r.json()["bloques"])
    assert r.json()["desactualizado"] is False


@pytest.mark.parametrize(("tipo", "desactualizado"), [("acceso", False), ("mantenimiento", True)])
def test_api_layouts_de_antes_con_caminos_guia_piden_volver_a_generar(api, proyecto, db, monkeypatch, tipo, desactualizado):  # noqa: F811
    """
    Un layout generado antes de este cambio no pegaba los bloques a los
    caminos internos ni de mantenimiento: si el terreno tiene alguno, se
    marca desactualizado. Con solo caminos de acceso, nada cambió.
    """
    import app.services.layout as servicio
    from app.models.layout import Layout
    from app.models.proyecto import Proyecto
    from app.services.equipo import obtener_configuracion
    from app.services.terreno import obtener_terreno

    pid, h = proyecto
    camino = {"nombre": None, "tipo": tipo, "vertices": _camino(_girar_puntos([[50, -5], [50, 65]], 30))}
    api.post(f"/api/proyectos/{pid}/terreno/caminos", headers=h, json=camino)
    api.post(f"/api/proyectos/{pid}/layout", headers=h, json=PARAMETROS)

    # La huella como se calculaba antes: sin los caminos guía
    with monkeypatch.context() as m:
        m.setattr(servicio, "_es_guia", lambda c: False)
        anterior = servicio.calcular_huella(db.get(Proyecto, pid), obtener_terreno(db, pid), obtener_configuracion(db, pid))
    db.query(Layout).filter(Layout.proyecto_id == pid).one().huella = anterior
    db.flush()

    assert api.get(f"/api/proyectos/{pid}/layout", headers=h).json()["desactualizado"] is desactualizado
