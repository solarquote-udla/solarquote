"""
Orientación de los bloques (RF-03).

Revisión del 25 de noviembre: en los planos reales de HEXtructure los
bloques siguen el terreno, no siempre el norte, y no
siempre con las filas en la misma dirección. "Alineado al terreno" prueba
cada dirección de lado con las filas a lo largo y de través, y se queda con
la que más paneles ubica. Las dos orientaciones se calculan siempre para
sugerir la mejor.
"""

from functools import partial
import math

import pytest
from fastapi.testclient import TestClient
from shapely.affinity import rotate
from shapely.geometry import Polygon
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import crear_access_token
from app.main import app
from app.models.cliente import Cliente, TipoIdentificacion
from app.services.calculo_layout import (
    LayoutImposible,
    PanelLayout,
    ParametrosLayout as _ParametrosLayout,
    angulos_del_terreno,
    generar_layout,
)
from tests.fabricas import LAYOUT_CLASICO, crear_usuario
from tests.test_layout import PANEL_PLANO, rectangulo
from tests.test_proyecto_avance import EQUIPO

# Estas pruebas se escribieron con pasillos de 2 m; desde el 17 de diciembre el
# defecto es 1 m (Santi). Se fijan en 2 para que sigan midiendo lo mismo.
ParametrosLayout = partial(_ParametrosLayout, pasillo_este_oeste_m=2.0, pasillo_norte_sur_m=2.0)

# Panel de 720 Wp de las proformas reales
PANEL_720 = PanelLayout(largo_mm=2384, ancho_mm=1303, potencia_wp=720, angulo_montaje=7.5)

# Planta del caso de referencia (1.209,6 kWp): cuatro esquinas del plano
# real, coordenadas UTM redondeadas al metro, llevadas a la primera.
TERRENO_REFERENCIA = [[0, 0], [29, -26], [122, 100], [92, 122]]


def _girado(vertices: list[list[float]], grados: float) -> list[list[float]]:
    """El terreno girado `grados` en sentido antihorario, con vértices redondeados al mm."""
    poligono = rotate(Polygon(vertices), grados, origin=(0, 0))
    return [[round(x, 3), round(y, 3)] for x, y in list(poligono.exterior.coords)[:-1]]


def _angulo_lado(p: list[float], q: list[float]) -> float:
    return math.degrees(math.atan2(q[1] - p[1], q[0] - p[0]))


def _paralelo_o_perpendicular(a: float, b: float) -> bool:
    diferencia = (a - b) % 90
    return min(diferencia, 90 - diferencia) < 0.01


# angulos_del_terreno


def test_rectangulo_recto_propone_norte_y_su_giro_de_90():
    """Filas a lo largo de un lado o de través: dos posiciones por dirección."""
    assert sorted(angulos_del_terreno(rectangulo(100, 60))) == [-90, 0]


def test_lados_paralelos_no_repiten_direccion():
    """Un rectángulo girado tiene 4 lados pero una sola dirección (y su perpendicular)."""
    angulos = angulos_del_terreno(_girado(rectangulo(100, 60), 30))
    assert len(angulos) == 2


def test_lado_muy_corto_no_propone_direccion():
    """Un quiebre de 2 m en un terreno de 100 m no ordena los bloques."""
    terreno = [[0, 0], [100, 0], [100, 60], [2, 60], [0, 58]]
    assert len(angulos_del_terreno(terreno)) == 2


# generar_layout


def test_caso_referencia_alineado_al_terreno_da_los_seis_bloques():
    """
    Con el terreno real del caso de referencia, L = 10 y A = 28, siguiendo el norte no
    entra ningún bloque; alineados con la franja y con las filas de través,
    entran los 6 bloques de 10 × 28 de su proforma (1.680 paneles).
    El pasillo de 1,5 m es el que deja el plano real.
    """
    parametros = ParametrosLayout(
        paneles_largo=10, paneles_ancho=28, pasillo_este_oeste_m=1.5, pasillo_norte_sur_m=1.5,
        separacion_largo_m=0.06, separacion_ancho_m=0.02, paneles_ancho_minimo=28,
    )
    r = generar_layout(TERRENO_REFERENCIA, [], PANEL_720, parametros, orientacion_norte=0, latitud=-1.05, orientacion_bloques="terreno")

    assert r.total_paneles == 1680
    assert [(t.paneles_largo, t.paneles_ancho, t.repeticiones) for t in r.tipos] == [(10, 28, 6)]
    assert r.paneles_norte == 0 and r.paneles_terreno == 1680
    assert r.orientacion_bloques == "terreno"
    poligono = Polygon(TERRENO_REFERENCIA).buffer(1e-3)
    assert all(poligono.contains(Polygon(b.vertices)) for b in r.bloques)


def test_siguiendo_el_norte_sin_lugar_sugiere_alinear():
    parametros = ParametrosLayout(
        paneles_largo=10, paneles_ancho=28, pasillo_este_oeste_m=1.5, pasillo_norte_sur_m=1.5, paneles_ancho_minimo=28,
    )
    with pytest.raises(LayoutImposible, match="Alineando los bloques con el terreno sí entran"):
        generar_layout(TERRENO_REFERENCIA, [], PANEL_720, parametros, orientacion_norte=0, latitud=-1.05)


def test_terreno_girado_alineado_entra_como_el_recto():
    """El rectángulo de 100 × 60 girado 30°: alineado entra lo mismo que recto, y los bloques quedan paralelos."""
    terreno = _girado(rectangulo(100, 60), 30)
    parametros = ParametrosLayout(paneles_ancho=24)

    al_norte = generar_layout(terreno, [], PANEL_PLANO, parametros, orientacion_norte=0)
    alineado = generar_layout(terreno, [], PANEL_PLANO, parametros, orientacion_norte=0, orientacion_bloques="terreno")

    assert alineado.total_paneles >= 1764
    assert al_norte.total_paneles < alineado.total_paneles
    lado = _angulo_lado(terreno[0], terreno[1])
    for b in alineado.bloques:
        assert _paralelo_o_perpendicular(_angulo_lado(b.vertices[0], b.vertices[1]), lado)


def test_la_comparacion_de_orientaciones_va_en_el_resultado_y_no_en_los_avisos():
    """Revisión del 1 de diciembre: el aviso repetía lo que dice la pantalla bajo el selector."""
    terreno = _girado(rectangulo(100, 60), 30)
    norte = generar_layout(terreno, [], PANEL_PLANO, ParametrosLayout(paneles_ancho=24), orientacion_norte=0)
    alineado = generar_layout(terreno, [], PANEL_PLANO, ParametrosLayout(paneles_ancho=24), orientacion_norte=0, orientacion_bloques="terreno")
    assert norte.orientacion_bloques == "norte" and alineado.orientacion_bloques == "terreno"
    assert norte.paneles_terreno > norte.paneles_norte
    assert alineado.paneles_terreno == norte.paneles_terreno and alineado.paneles_norte == norte.paneles_norte
    for r in (norte, alineado):
        assert not any("entrarían" in a or "Bloques alineados" in a for a in r.advertencias)


def test_a_igualdad_de_paneles_elige_el_giro_mas_cercano_al_norte():
    """En un cuadrado, el norte y su giro de 90° empatan: se queda el norte."""
    parametros = ParametrosLayout(paneles_largo=4, paneles_ancho=12, pasillo_este_oeste_m=2, pasillo_norte_sur_m=2)
    r = generar_layout(rectangulo(60, 60), [], PANEL_PLANO, parametros, orientacion_norte=0, orientacion_bloques="terreno")
    if r.paneles_terreno == r.paneles_norte:
        assert r.angulo_norte == 0


def test_mejor_usa_la_orientacion_que_mas_paneles_ubica():
    """Revisión del 6 de diciembre: la pantalla ya no pide elegir; "mejor" se queda con la que más paneles mete."""
    referencia = generar_layout(
        TERRENO_REFERENCIA, [], PANEL_720,
        ParametrosLayout(paneles_largo=10, paneles_ancho=28, pasillo_este_oeste_m=1.5, pasillo_norte_sur_m=1.5,
                         separacion_largo_m=0.06, separacion_ancho_m=0.02, paneles_ancho_minimo=28),
        orientacion_norte=0, orientacion_bloques="mejor",
    )
    assert referencia.orientacion_bloques == "terreno"
    assert referencia.total_paneles == 1680

    for terreno in (rectangulo(100, 60), _girado(rectangulo(100, 60), 30)):
        r = generar_layout(terreno, [], PANEL_PLANO, ParametrosLayout(paneles_ancho=24), orientacion_norte=0, orientacion_bloques="mejor")
        assert r.total_paneles == max(r.paneles_norte, r.paneles_terreno)


def test_mejor_con_empate_alinea_al_terreno():
    # Un rectángulo recto: el norte y el lado del terreno dan lo mismo
    r = generar_layout(rectangulo(100, 60), [], PANEL_PLANO, ParametrosLayout(paneles_ancho=24), orientacion_norte=0, orientacion_bloques="mejor")
    assert r.paneles_terreno == r.paneles_norte
    assert r.orientacion_bloques == "terreno"


def test_orientacion_desconocida_se_rechaza():
    with pytest.raises(LayoutImposible, match="norte, terreno o mejor"):
        generar_layout(rectangulo(100, 60), [], PANEL_PLANO, ParametrosLayout(), orientacion_norte=0, orientacion_bloques="este")


# API

PARAMETROS = {
    "paneles_largo": 4,
    "pasillo_este_oeste_m": 2,
    "pasillo_norte_sur_m": 2,
    "tolerancia_proporcion": 0.2,
    "capacidad_deseada_kwp": None,
    **LAYOUT_CLASICO,
}


@pytest.fixture
def api(db: Session):
    app.dependency_overrides[get_db] = lambda: db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_db, None)


@pytest.fixture
def proyecto(api, db):
    """El rectángulo de 100 × 60 girado 30°, con el norte hacia arriba y panel plano."""
    usuario = crear_usuario(db)
    cliente = Cliente(nombre="Cliente orientación", tipo_identificacion=TipoIdentificacion.RUC, identificacion="1710034065001")
    db.add(cliente)
    db.flush()
    h = {"Authorization": f"Bearer {crear_access_token(usuario_id=usuario.id, version=usuario.version_token)}"}
    pid = api.post(
        "/api/proyectos",
        headers=h,
        json={"nombre": "Orientación", "cliente_id": cliente.id, "ubicacion": None, "latitud": None, "longitud": None, "notas": None},
    ).json()["id"]
    vertices = _girado(rectangulo(100, 60), 30)
    r = api.post(
        f"/api/proyectos/{pid}/terreno",
        headers=h,
        json={"vertices": vertices, "orientacion_norte": 0, "notas": None, "caminos": []},
    )
    assert r.status_code in (200, 201), r.text
    assert api.put(f"/api/proyectos/{pid}/equipo", headers=h, json={**EQUIPO, "angulo_montaje": 0}).status_code == 200
    return pid, h


def test_por_defecto_los_bloques_siguen_el_norte_y_se_informa_la_alternativa(api, proyecto):
    pid, h = proyecto
    r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json=PARAMETROS)
    assert r.status_code == 200
    assert r.json()["parametros"]["orientacion_bloques"] == "norte"
    assert r.json()["angulo_norte"] == 0
    por_orientacion = r.json()["paneles_por_orientacion"]
    assert por_orientacion["terreno"] > por_orientacion["norte"] == r.json()["total_paneles"]


def test_api_mejor_guarda_la_orientacion_que_se_uso(api, proyecto):
    pid, h = proyecto
    r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json={**PARAMETROS, "orientacion_bloques": "mejor"})
    assert r.status_code == 200, r.text
    por_orientacion = r.json()["paneles_por_orientacion"]
    assert r.json()["total_paneles"] == max(por_orientacion.values())
    guardado = api.get(f"/api/proyectos/{pid}/layout", headers=h).json()
    assert guardado["parametros"]["orientacion_bloques"] == "terreno"


def test_alineado_al_terreno_se_guarda(api, proyecto):
    pid, h = proyecto
    r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json={**PARAMETROS, "orientacion_bloques": "terreno"})
    assert r.status_code == 200
    assert r.json()["total_paneles"] >= 1764
    assert _paralelo_o_perpendicular(r.json()["angulo_norte"], -30)

    guardado = api.get(f"/api/proyectos/{pid}/layout", headers=h).json()
    assert guardado["parametros"]["orientacion_bloques"] == "terreno"


def test_editar_conserva_el_giro_de_los_bloques(api, proyecto):
    """Al editar, el backend rehace cada bloque con el giro con que se generó."""
    pid, h = proyecto
    generado = api.post(f"/api/proyectos/{pid}/layout", headers=h, json={**PARAMETROS, "orientacion_bloques": "terreno"}).json()
    bloques = [{"origen": b["vertices"][3], "paneles_ancho": b["paneles_ancho"]} for b in generado["bloques"][:-1]]

    r = api.put(f"/api/proyectos/{pid}/layout/bloques", headers=h, json={"bloques": bloques})

    assert r.status_code == 200, r.text
    assert r.json()["angulo_norte"] == pytest.approx(generado["angulo_norte"], abs=1e-6)
    assert r.json()["parametros"]["orientacion_bloques"] == "terreno"

    def esquinas(bloques):
        return sorted(tuple(round(c, 2) for punto in b["vertices"] for c in punto) for b in bloques)

    assert esquinas(r.json()["bloques"]) == esquinas(generado["bloques"][:-1])


def test_orientacion_invalida_responde_422(api, proyecto):
    pid, h = proyecto
    r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json={**PARAMETROS, "orientacion_bloques": "este"})
    assert r.status_code == 422


# Revisión de Esteban del #107 y del #109


def test_si_alineado_no_entra_nada_se_usa_el_norte_y_se_avisa(monkeypatch):
    """No se cambia en silencio lo pedido: el resultado dice que usó el norte y por qué."""
    import app.services.calculo_layout as calculo

    monkeypatch.setattr(calculo, "angulos_del_terreno", lambda terreno: [])
    r = calculo.generar_layout(
        rectangulo(100, 60), [], PANEL_PLANO, ParametrosLayout(paneles_ancho=24), orientacion_norte=0, orientacion_bloques="terreno"
    )
    assert r.orientacion_bloques == "norte"
    assert any("así no entra ningún bloque. Se alinearon con el norte." in a for a in r.advertencias)


def test_se_guarda_la_orientacion_que_se_uso(api, proyecto, monkeypatch):
    import app.services.calculo_layout as calculo

    monkeypatch.setattr(calculo, "angulos_del_terreno", lambda terreno: [])
    pid, h = proyecto
    r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json={**PARAMETROS, "orientacion_bloques": "terreno"})
    assert r.status_code == 200
    assert r.json()["parametros"]["orientacion_bloques"] == "norte"


def test_corregir_la_latitud_no_desactualiza_el_layout(api, proyecto):
    """La latitud ya no cambia el layout (#109): corregirla en el Paso 1 no obliga a regenerar ni bloquea la edición."""
    pid, h = proyecto
    generado = api.post(f"/api/proyectos/{pid}/layout", headers=h, json=PARAMETROS).json()
    assert api.patch(f"/api/proyectos/{pid}", headers=h, json={"latitud": 0.35}).status_code == 200

    assert api.get(f"/api/proyectos/{pid}/layout", headers=h).json()["desactualizado"] is False
    bloques = [{"origen": b["vertices"][3], "paneles_ancho": b["paneles_ancho"]} for b in generado["bloques"]]
    assert api.put(f"/api/proyectos/{pid}/layout/bloques", headers=h, json={"bloques": bloques}).status_code == 200


def test_layout_con_la_huella_anterior_sigue_al_dia(api, proyecto, db):
    """Un layout generado antes del cambio guardó la huella con la latitud: no debe aparecer desactualizado."""
    from app.models.layout import Layout
    from app.models.proyecto import Proyecto
    from app.services.equipo import obtener_configuracion
    from app.services.layout import _datos_huella, calcular_huella
    from app.services.terreno import obtener_terreno

    pid, h = proyecto
    api.post(f"/api/proyectos/{pid}/layout", headers=h, json=PARAMETROS)
    proyecto_db = db.get(Proyecto, pid)
    layout = db.query(Layout).filter(Layout.proyecto_id == pid).one()
    layout.huella = _datos_huella(proyecto_db, obtener_terreno(db, pid), obtener_configuracion(db, pid), con_latitud=True)
    db.flush()

    assert api.get(f"/api/proyectos/{pid}/layout", headers=h).json()["desactualizado"] is False
    # Corregir la latitud después tampoco lo desactualiza: la huella vieja se pasa a la de hoy
    assert api.patch(f"/api/proyectos/{pid}", headers=h, json={"latitud": -1.5}).status_code == 200
    db.expire_all()
    assert db.query(Layout).filter(Layout.proyecto_id == pid).one().huella == calcular_huella(
        db.get(Proyecto, pid), obtener_terreno(db, pid), obtener_configuracion(db, pid)
    )
    assert api.get(f"/api/proyectos/{pid}/layout", headers=h).json()["desactualizado"] is False
    # Si después cambia algo de verdad (el terreno), sí queda desactualizado
    api.patch(f"/api/proyectos/{pid}/terreno", headers=h, json={"vertices": [[0, 0], [90, 0], [90, 60], [0, 60]]})
    assert api.get(f"/api/proyectos/{pid}/layout", headers=h).json()["desactualizado"] is True


def test_api_la_comparacion_de_orientaciones_esta_en_la_respuesta_y_no_en_los_avisos(api, proyecto):
    """Revisión del 1 de diciembre: la pantalla la muestra bajo el selector solo cuando importa; en los avisos, nunca."""
    pid, h = proyecto
    for capacidad in (None, 20, 100000):
        r = api.post(f"/api/proyectos/{pid}/layout", headers=h, json={**PARAMETROS, "capacidad_deseada_kwp": capacidad}).json()
        assert not any("entrarían" in a or "Bloques alineados" in a for a in r["advertencias"])
        assert r["paneles_por_orientacion"]["terreno"] > r["paneles_por_orientacion"]["norte"]
