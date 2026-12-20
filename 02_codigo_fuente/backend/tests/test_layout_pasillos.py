"""
Pasillos del layout (sesión con Santi del 17 de diciembre): lo normal
entre bloques es 1 m, y donde van los inversores el pasillo entre
franjas es más ancho (3 m), cada tantas franjas según el proyecto.
"""

from app.services.calculo_layout import (
    PASILLO_DEFECTO_M,
    PASILLO_INVERSORES_DEFECTO_M,
    PanelLayout,
    ParametrosLayout,
    generar_layout,
)
from app.schemas.layout import LayoutGenerar
from tests.fabricas import LAYOUT_CLASICO
from tests.test_layout import rectangulo
from tests.test_layout_orientacion_bloques import PARAMETROS, api, proyecto  # noqa: F401

PANEL_PLANO = PanelLayout(largo_mm=2278, ancho_mm=1134, potencia_wp=580, angulo_montaje=0)
LARGO = 4 * 2.278  # una franja de bloques de L = 4, a lo ancho del terreno


def _columnas(resultado) -> list[float]:
    """Dónde empieza cada franja (x mínima de sus bloques), de oeste a este."""
    return sorted({round(min(x for x, _ in b.vertices), 3) for b in resultado.bloques})


def _huecos(columnas: list[float]) -> list[float]:
    return [round(b - a - LARGO, 3) for a, b in zip(columnas, columnas[1:])]


def test_los_pasillos_por_defecto_miden_1_m():
    assert PASILLO_DEFECTO_M == 1.0
    assert LayoutGenerar().pasillo_este_oeste_m == 1.0
    assert LayoutGenerar().pasillo_norte_sur_m == 1.0
    assert LayoutGenerar().pasillo_inversores_cada is None
    assert LayoutGenerar().pasillo_inversores_m == PASILLO_INVERSORES_DEFECTO_M == 3.0


def test_con_1_m_entran_mas_franjas_que_con_2_m():
    # 101 m de ancho: con 2 m entran 9 franjas de 9,112 m; con 1 m, 10
    dos = generar_layout(
        rectangulo(101, 60), [], PANEL_PLANO,
        ParametrosLayout(paneles_ancho=24, pasillo_este_oeste_m=2, pasillo_norte_sur_m=2), orientacion_norte=0,
    )
    uno = generar_layout(rectangulo(101, 60), [], PANEL_PLANO, ParametrosLayout(paneles_ancho=24), orientacion_norte=0)
    assert set(_huecos(_columnas(uno))) == {1.0}
    assert (len(_columnas(dos)), len(_columnas(uno))) == (9, 10)
    assert uno.total_paneles > dos.total_paneles


def test_pasillo_de_inversores_cada_dos_franjas():
    r = generar_layout(
        rectangulo(120, 60), [], PANEL_PLANO,
        ParametrosLayout(paneles_ancho=24, pasillo_inversores_cada=2, pasillo_inversores_m=3), orientacion_norte=0,
    )
    huecos = _huecos(_columnas(r))
    # Franja, 1 m, franja, 3 m, franja, 1 m, franja, 3 m...
    assert huecos[:4] == [1.0, 3.0, 1.0, 3.0]
    assert all(h == (3.0 if i % 2 else 1.0) for i, h in enumerate(huecos))


def test_el_ancho_del_pasillo_de_inversores_se_puede_cambiar():
    r = generar_layout(
        rectangulo(120, 60), [], PANEL_PLANO,
        ParametrosLayout(paneles_ancho=24, pasillo_inversores_cada=3, pasillo_inversores_m=4.5), orientacion_norte=0,
    )
    huecos = _huecos(_columnas(r))
    assert huecos[:3] == [1.0, 1.0, 4.5]


def test_sin_pasillo_de_inversores_todas_las_franjas_van_al_pasillo_normal():
    r = generar_layout(
        rectangulo(120, 60), [], PANEL_PLANO,
        ParametrosLayout(paneles_ancho=24, pasillo_inversores_cada=None, pasillo_inversores_m=3), orientacion_norte=0,
    )
    assert set(_huecos(_columnas(r))) == {1.0}


def test_con_un_camino_interno_a_lo_largo_de_las_columnas_avisa_que_no_agrega_el_pasillo_de_inversores():
    camino = rectangulo(4, 60, x=50)
    r = generar_layout(
        rectangulo(120, 60), [camino], PANEL_PLANO,
        ParametrosLayout(paneles_ancho=24, pasillo_inversores_cada=2), orientacion_norte=0, caminos_guia=[True],
    )
    assert any("no se agrega el pasillo de inversores" in a for a in r.advertencias)


def test_un_camino_interno_atravesado_no_ancla_columnas_y_el_pasillo_de_inversores_si_se_pone():
    """Revisión de Esteban del #202: terreno de 120 × 60 y camino de 120 × 4 en y = 28."""
    camino = rectangulo(120, 4, y=28)
    r = generar_layout(
        rectangulo(120, 60), [camino], PANEL_PLANO,
        ParametrosLayout(paneles_ancho=10, pasillo_inversores_cada=2), orientacion_norte=0, caminos_guia=[True],
    )
    assert _huecos(_columnas(r))[:4] == [1.0, 3.0, 1.0, 3.0]
    assert not any("no se agrega el pasillo de inversores" in a for a in r.advertencias)


def test_la_api_guarda_y_devuelve_el_pasillo_de_inversores(api, proyecto):  # noqa: F811
    pid, h = proyecto
    cuerpo = {**PARAMETROS, **LAYOUT_CLASICO, "pasillo_este_oeste_m": 1, "pasillo_inversores_cada": 2, "pasillo_inversores_m": 3.5}
    r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json=cuerpo)
    assert r.status_code in (200, 201), r.text
    guardado = api.get(f"/api/proyectos/{pid}/layout", headers=h).json()
    assert guardado["parametros"]["pasillo_inversores_cada"] == 2
    assert guardado["parametros"]["pasillo_inversores_m"] == 3.5


def test_la_api_rechaza_un_pasillo_de_inversores_fuera_de_rango(api, proyecto):  # noqa: F811
    pid, h = proyecto
    for malo in (
        {"pasillo_inversores_cada": 0},
        {"pasillo_inversores_m": 25},
        # Revisión de Esteban del #202: ni 0 m ni más angosto que el pasillo normal
        {"pasillo_inversores_cada": 2, "pasillo_inversores_m": 0},
        {"pasillo_inversores_cada": 2, "pasillo_inversores_m": 1.5, "pasillo_este_oeste_m": 2},
    ):
        r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json={**PARAMETROS, **malo})
        assert r.status_code == 422, malo
