"""
Panel Trina Vertex N 720 W del catálogo (migración e8902ff5cea3), el de
las proformas reales (pedido de Joseph, 4 de diciembre de 2026).
"""

import importlib.util
from pathlib import Path

from app.schemas.panel_catalogo import PanelCatalogoCrear

_RUTA = next(Path(__file__).parents[1].glob("alembic/versions/*e8902ff5cea3*.py"))
_spec = importlib.util.spec_from_file_location("migracion_panel_trina", _RUTA)
migracion = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(migracion)


def test_el_panel_pasa_las_validaciones_de_la_api():
    PanelCatalogoCrear(
        marca=migracion.MARCA,
        modelo=migracion.MODELO,
        potencia_wp=migracion.POTENCIA_WP,
        largo_mm=migracion.LARGO_MM,
        ancho_mm=migracion.ANCHO_MM,
        voc_v=migracion.VOC_V,
        vmp_v=migracion.VMP_V,
    )


def test_es_el_mismo_tamano_que_pidio_joseph():
    assert migracion.POTENCIA_WP == 720
    assert (migracion.LARGO_MM, migracion.ANCHO_MM) == (2384, 1303)
