"""Eliminar un proyecto: qué se borra con él y cuándo no se permite."""

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.permisos import Permiso
from app.core.security import crear_access_token
from app.main import app
from app.models.boceto import BloqueBoceto, Boceto
from app.models.cliente import Cliente, TipoIdentificacion
from app.models.cotizacion import Cotizacion, EstadoCotizacion, ItemCotizacion, MaterialCotizado, TramoPagoCotizacion
from app.models.equipo import ConfiguracionEquipo, InversorEquipo
from app.models.layout import BloqueLayout, Layout
from app.models.material import Material
from app.models.proyecto import EstadoProyecto, Proyecto
from app.models.terreno import Terreno
from tests.fabricas import LAYOUT_CLASICO, crear_usuario, perfil_personalizado
from tests.test_proyecto_avance import EQUIPO


@pytest.fixture
def api(db: Session):
    app.dependency_overrides[get_db] = lambda: db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_db, None)


@pytest.fixture
def usuario(db):
    return crear_usuario(db)


def _sesion(usuario) -> dict[str, str]:
    return {"Authorization": f"Bearer {crear_access_token(usuario_id=usuario.id, version=usuario.version_token)}"}


@pytest.fixture
def h(usuario):
    return _sesion(usuario)


@pytest.fixture
def proyecto(db, usuario) -> Proyecto:
    cliente = Cliente(nombre="Cliente Ejemplo", tipo_identificacion=TipoIdentificacion.RUC, identificacion="1710034065001")
    db.add(cliente)
    db.flush()
    nuevo = Proyecto(nombre="Prueba", cliente_id=cliente.id, usuario_id=usuario.id)
    db.add(nuevo)
    db.commit()
    return nuevo


def _cotizar(db, proyecto, usuario, **campos) -> Cotizacion:
    material = Material(codigo="VAR-PRUEBA", nombre="Varilla", unidad="unidad")
    cotizacion = Cotizacion(
        numero_proforma="CT-901-2026",
        usuario_id=usuario.id,
        cliente_id=proyecto.cliente_id,
        proyecto_id=proyecto.id,
        cliente_nombre="Cliente Ejemplo",
        proyecto_nombre=proyecto.nombre,
        items=[ItemCotizacion(paneles_largo=4, paneles_ancho=12, bloques=2)],
        materiales=[MaterialCotizado(material=material, cantidad=8, cantidad_calculada=8, precio_unitario=7)],
        pagos=[TramoPagoCotizacion(orden=0, nombre="Anticipo", porcentaje=100)],
        **campos,
    )
    proyecto.estado = EstadoProyecto.COTIZADO
    db.add(cotizacion)
    db.commit()
    return cotizacion


def _cuantos(db, modelo) -> int:
    return db.scalar(select(func.count()).select_from(modelo))


def test_elimina_el_proyecto_con_terreno_equipo_y_layout(api, db, h, proyecto):
    pid, cliente_id = proyecto.id, proyecto.cliente_id
    terreno = {"vertices": [[0, 0], [60, 0], [60, 40], [0, 40]], "orientacion_norte": 0, "notas": None, "caminos": []}
    assert api.post(f"/api/proyectos/{pid}/terreno", headers=h, json=terreno).status_code in (200, 201)
    assert api.put(f"/api/proyectos/{pid}/equipo", headers=h, json=EQUIPO).status_code == 200
    layout = {"paneles_largo": 4, "tolerancia_proporcion": 0.2, "capacidad_deseada_kwp": None, **LAYOUT_CLASICO}
    assert api.post(f"/api/proyectos/{pid}/layout", headers=h, json=layout).status_code == 200
    assert _cuantos(db, BloqueLayout) > 0

    assert api.delete(f"/api/proyectos/{pid}", headers=h).status_code == 204

    assert api.get(f"/api/proyectos/{pid}", headers=h).status_code == 404
    for modelo in (Terreno, ConfiguracionEquipo, InversorEquipo, Layout, BloqueLayout):
        assert _cuantos(db, modelo) == 0
    assert db.get(Cliente, cliente_id) is not None


def test_elimina_el_boceto_del_proyecto(api, db, h, proyecto, usuario):
    db.add(
        Boceto(
            proyecto_id=proyecto.id, usuario_id=usuario.id, nombre_archivo="plano.pdf", formato="pdf",
            tamano_bytes=3, contenido=b"pdf", metodo="ia", advertencias=[],
            bloques=[BloqueBoceto(orden=0, paneles_largo=4, paneles_ancho=12, repeticiones=1, orientacion="vertical")],
        )
    )
    db.commit()

    assert api.delete(f"/api/proyectos/{proyecto.id}", headers=h).status_code == 204
    assert _cuantos(db, Boceto) == 0
    assert _cuantos(db, BloqueBoceto) == 0


def test_elimina_la_cotizacion_sin_enviar_y_deja_el_material(api, db, h, proyecto, usuario):
    _cotizar(db, proyecto, usuario)

    assert api.delete(f"/api/proyectos/{proyecto.id}", headers=h).status_code == 204
    for modelo in (Cotizacion, ItemCotizacion, MaterialCotizado, TramoPagoCotizacion):
        assert _cuantos(db, modelo) == 0
    assert db.scalar(select(Material).where(Material.codigo == "VAR-PRUEBA")) is not None


@pytest.mark.parametrize(
    ("campos", "motivo"),
    [
        ({"enviada_at": datetime(2026, 12, 20, tzinfo=timezone.utc)}, "ya se envió al cliente"),
        ({"estado": EstadoCotizacion.DESPACHADA}, "ya está despachada"),
        ({"estado": EstadoCotizacion.RECIBIDA}, "ya está recibida"),
        (
            {"estado": EstadoCotizacion.INSTALADA, "instalada_at": datetime(2026, 12, 20, tzinfo=timezone.utc)},
            "ya está instalada",
        ),
        ({"cancelada_at": datetime(2026, 12, 20, tzinfo=timezone.utc)}, "está cancelada"),
    ],
)
def test_no_elimina_si_ya_se_envio_o_se_despacho(api, db, h, proyecto, usuario, campos, motivo):
    _cotizar(db, proyecto, usuario, **campos)

    respuesta = api.delete(f"/api/proyectos/{proyecto.id}", headers=h)

    assert respuesta.status_code == 409
    assert motivo in respuesta.json()["detail"]
    assert "CT-901-2026" in respuesta.json()["detail"]
    assert _cuantos(db, Proyecto) == 1
    assert _cuantos(db, Cotizacion) == 1


def test_no_toca_otros_proyectos(api, db, h, proyecto, usuario):
    otro = Proyecto(nombre="Otro", cliente_id=proyecto.cliente_id, usuario_id=usuario.id)
    db.add(otro)
    db.commit()
    _cotizar(db, otro, usuario)

    assert api.delete(f"/api/proyectos/{proyecto.id}", headers=h).status_code == 204
    assert api.get(f"/api/proyectos/{otro.id}", headers=h).status_code == 200
    assert _cuantos(db, Cotizacion) == 1


def test_404_si_no_existe(api, h):
    assert api.delete("/api/proyectos/999999", headers=h).status_code == 404


def test_con_solo_historial_no_se_puede_eliminar(api, db, proyecto):
    consulta = crear_usuario(db, perfil_personalizado(db, Permiso.HISTORIAL))
    assert api.delete(f"/api/proyectos/{proyecto.id}", headers=_sesion(consulta)).status_code == 403
    assert _cuantos(db, Proyecto) == 1
