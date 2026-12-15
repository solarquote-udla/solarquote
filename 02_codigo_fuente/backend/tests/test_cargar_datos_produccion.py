"""
Carga de catálogo, precios y usuarios reales en la base nueva
(scripts/cargar_datos_produccion.py, SQ-198).
"""

import json
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from app.core.security import verificar_password
from app.models.inversor import Inversor
from app.models.material import Material, PrecioMaterial
from app.models.panel import PanelCatalogo
from app.models.usuario import Usuario
from app.services.material import CODIGOS_FORMULA
from scripts.cargar_datos_produccion import DatosProduccion, clave_temporal, ejecutar, leer_datos
from tests.fabricas import crear_usuario, perfil_gerente, perfil_produccion

EJEMPLO = Path(__file__).resolve().parent.parent / "scripts" / "datos_produccion.ejemplo.json"
PANEL = {"marca": "Trina Solar", "modelo": "Vertex N 720", "potencia_wp": 720, "largo_mm": 2384, "ancho_mm": 1303, "voc_v": 49.4, "vmp_v": 41.3}
INVERSOR = {"marca": "Huawei", "modelo": "SUN2000-330KTL-H1", "potencia_kw": 300}


def _base_migrada(db: Session) -> None:
    """Lo que dejan las migraciones: materiales de la fórmula con precio y los dos perfiles."""
    antes = datetime(2026, 1, 1, tzinfo=timezone.utc)
    for codigo in sorted(CODIGOS_FORMULA):
        material = Material(codigo=codigo, nombre=codigo, unidad="unidad")
        db.add(material)
        db.flush()
        db.add(PrecioMaterial(material_id=material.id, precio=Decimal("1.00"), vigente_desde=antes))
    perfil_gerente(db)
    perfil_produccion(db)
    db.commit()


def _precio(db: Session, codigo: str) -> Decimal:
    material = db.query(Material).filter_by(codigo=codigo).one()
    return db.query(PrecioMaterial).filter_by(material_id=material.id, vigente_hasta=None).one().precio


def _datos(**campos) -> DatosProduccion:
    return DatosProduccion.model_validate({"paneles": [PANEL], "inversores": [INVERSOR], **campos})


# Archivo de datos


def test_el_ejemplo_tiene_el_formato_correcto_salvo_lo_que_falta_completar(tmp_path):
    texto = EJEMPLO.read_text(encoding="utf-8")
    completo = texto.replace('"COMPLETAR"', '"6.20"').replace("COMPLETAR", "hextructure")
    datos = json.loads(completo)
    datos["paneles"][1].update(marca="JA Solar", modelo="JAM66", potencia_wp=620, largo_mm=2382, ancho_mm=1134, voc_v=48, vmp_v=40)
    datos["inversores"][1].update(marca="Huawei", modelo="SUN2000-100KTL-M2", potencia_kw=100)
    for u in datos["usuarios"]:
        u["nombre"] = "Persona de HEXtructure"
    archivo = tmp_path / "datos.json"
    archivo.write_text(json.dumps(datos), encoding="utf-8")

    leidos = leer_datos(archivo)

    assert {m.codigo for m in leidos.materiales} >= CODIGOS_FORMULA
    assert [u.perfil for u in leidos.usuarios] == ["gerente", "produccion"]


def test_no_carga_un_archivo_con_datos_por_completar():
    with pytest.raises(SystemExit, match="por completar"):
        leer_datos(EJEMPLO)


def test_rechaza_un_perfil_desconocido(tmp_path):
    archivo = tmp_path / "datos.json"
    archivo.write_text(json.dumps({"usuarios": [{"nombre": "Ana Pérez", "email": "ana@ejemplo.com", "perfil": "admin"}]}))
    with pytest.raises(SystemExit, match="'gerente' o 'produccion'"):
        leer_datos(archivo)


def test_la_clave_temporal_cumple_la_politica():
    for _ in range(50):
        clave = clave_temporal()
        assert len(clave) >= 8
        assert any(c.isalpha() for c in clave) and any(c.isdigit() for c in clave)


# Carga


def test_sin_aplicar_no_guarda_nada(db: Session):
    _base_migrada(db)
    datos = _datos(
        materiales=[{"codigo": "VAR1650", "nombre": "Varilla 1650 mm", "precio": "7.20"}],
        usuarios=[{"nombre": "Ana Pérez", "email": "ana@ejemplo.com", "perfil": "gerente"}],
    )

    resumen = ejecutar(db, datos, aplicar=False)

    assert "Panel nuevo: Trina Solar Vertex N 720 (720 Wp)" in resumen.cambios
    assert "Precio VAR1650: $ 1.00 → $ 7.20" in resumen.cambios
    assert resumen.claves == []
    assert db.query(PanelCatalogo).count() == 0
    assert db.query(Usuario).count() == 0
    assert _precio(db, "VAR1650") == Decimal("1.00")


def test_aplica_catalogo_precios_y_usuarios(db: Session):
    _base_migrada(db)
    datos = _datos(
        materiales=[
            {"codigo": "VAR1650", "nombre": "Varilla 1650 mm", "precio": "7.20"},
            {"codigo": "VAR1350", "nombre": "VAR1350", "precio": 1.0},
            {"codigo": "LOG", "nombre": "Logística", "precio": "0.00"},
        ],
        usuarios=[
            {"nombre": "Ana  Pérez", "email": "Ana@Ejemplo.com", "perfil": "gerente"},
            {"nombre": "Luis Andrade", "email": "luis@ejemplo.com", "perfil": "produccion"},
        ],
    )

    resumen = ejecutar(db, datos, aplicar=True)

    assert db.query(PanelCatalogo).filter_by(modelo="Vertex N 720").one().activo
    assert db.query(Inversor).filter_by(modelo="SUN2000-330KTL-H1").one().potencia_kw == 300
    var1650 = db.query(Material).filter_by(codigo="VAR1650").one()
    assert var1650.nombre == "Varilla 1650 mm"
    assert _precio(db, "VAR1650") == Decimal("7.20")
    assert db.query(PrecioMaterial).filter_by(material_id=var1650.id).count() == 2
    assert not any(c.startswith("Precio VAR1350") for c in resumen.cambios)
    assert "Material nuevo: LOG Logística" in resumen.cambios
    assert any(c.startswith("Aviso: quedan con el precio de las migraciones") for c in resumen.cambios)

    ana = db.query(Usuario).filter_by(email="ana@ejemplo.com").one()
    assert ana.nombre == "Ana Pérez"
    assert ana.debe_cambiar_password
    assert ana.perfil.clave == "gerente_general"
    claves = dict(resumen.claves)
    assert verificar_password(claves["ana@ejemplo.com"], ana.password_hash)
    assert db.query(Usuario).filter_by(email="luis@ejemplo.com").one().perfil.clave == "personal_produccion"


def test_correrlo_dos_veces_no_duplica_nada(db: Session):
    _base_migrada(db)
    datos = _datos(
        materiales=[{"codigo": "VAR1650", "nombre": "Varilla 1650 mm", "precio": "7.20"}],
        usuarios=[{"nombre": "Ana Pérez", "email": "ana@ejemplo.com", "perfil": "gerente"}],
    )
    ejecutar(db, datos, aplicar=True)

    segunda = ejecutar(db, datos, aplicar=True)

    assert all(c.startswith(("Usuario ya existe", "Aviso:")) for c in segunda.cambios)
    assert segunda.claves == []
    assert db.query(PanelCatalogo).count() == 1
    assert db.query(PrecioMaterial).join(Material).filter(Material.codigo == "VAR1650").count() == 2


def test_un_usuario_que_ya_existe_no_se_toca(db: Session):
    _base_migrada(db)
    existente = crear_usuario(db, email="ana@ejemplo.com")
    hash_antes = existente.password_hash

    resumen = ejecutar(db, _datos(usuarios=[{"nombre": "Ana Pérez", "email": "ana@ejemplo.com", "perfil": "produccion"}]), aplicar=True)

    assert "Usuario ya existe, no se toca: ana@ejemplo.com" in resumen.cambios
    assert db.get(Usuario, existente.id).password_hash == hash_antes


def test_desactivar_otros_deja_inactivo_el_catalogo_de_referencia(db: Session):
    _base_migrada(db)
    db.add(PanelCatalogo(marca="LONGi", modelo="Hi-MO X10", potencia_wp=650, largo_mm=2382, ancho_mm=1134, voc_v=50, vmp_v=42))
    db.add(Inversor(marca="Huawei", modelo="SUN2000-100KTL-M2", potencia_kw=100))
    db.flush()

    resumen = ejecutar(db, _datos(desactivar_otros=True), aplicar=True)

    assert not db.query(PanelCatalogo).filter_by(modelo="Hi-MO X10").one().activo
    assert not db.query(Inversor).filter_by(modelo="SUN2000-100KTL-M2").one().activo
    assert "Panel desactivado: LONGi Hi-MO X10" in resumen.cambios
    assert db.query(PanelCatalogo).filter_by(modelo="Vertex N 720").one().activo


def test_sin_las_migraciones_se_detiene(db: Session):
    perfil_gerente(db)
    with pytest.raises(SystemExit, match="alembic upgrade head"):
        ejecutar(db, _datos(), aplicar=False)
