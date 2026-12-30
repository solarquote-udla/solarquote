"""
Lógica de negocio de proyectos.

`Proyecto` es un modelo compartido (ver MODELOS-COMPARTIDOS.md). Este
servicio solo lo lee y lo crea; no altera su estructura.
"""

from dataclasses import dataclass, field

from sqlalchemy import exists, select
from sqlalchemy.orm import Session, joinedload

from app.models.boceto import Boceto
from app.models.cliente import Cliente
from app.models.cotizacion import Cotizacion, EstadoCotizacion
from app.models.proyecto import EstadoProyecto, Proyecto
from app.models.equipo import ConfiguracionEquipo
from app.models.layout import Layout
from app.models.terreno import Terreno
from app.models.usuario import Usuario
from app.schemas.proyecto import ProyectoActualizar, ProyectoCrear


class ClienteNoDisponible(ValueError):
    """El cliente indicado no existe o fue dado de baja."""


class ProyectoNoEliminable(ValueError):
    """Su proforma ya se envió al cliente, ya tiene material despachado o está cancelada."""


def obtener_proyecto(db: Session, proyecto_id: int) -> Proyecto | None:
    return (
        db.query(Proyecto)
        .options(joinedload(Proyecto.cliente))
        .filter(Proyecto.id == proyecto_id)
        .one_or_none()
    )


def avanzar_a_en_diseno(proyecto: Proyecto) -> None:
    """
    Un proyecto pasa de borrador a en_diseño cuando se le define terreno
    o equipo, lo que ocurra primero.

    Solo avanza desde BORRADOR: si el proyecto ya estaba diseñado o
    cotizado, reconfigurarlo no lo hace retroceder. Qué pasa con un
    layout ya generado cuando cambian terreno o equipo es una decisión
    de RF-03 y se resuelve allí.

    No hace commit: lo hace quien llama, junto con el resto del cambio.
    """
    if proyecto.estado == EstadoProyecto.BORRADOR:
        proyecto.estado = EstadoProyecto.EN_DISENO


def avanzar_a_cotizado(proyecto: Proyecto) -> None:
    """
    Un proyecto pasa a cotizado en cuanto tiene su primera cotización,
    venga de borrador, en_diseño o diseñado. A diferencia del layout,
    cotizar no exige un estado previo puntual.

    Es el último estado: esto solo evita un UPDATE de más si ya estaba
    cotizado, no hay a dónde "retroceder".

    No hace commit: lo hace quien llama, junto con el resto del cambio.
    """
    if proyecto.estado != EstadoProyecto.COTIZADO:
        proyecto.estado = EstadoProyecto.COTIZADO


def listar_proyectos(db: Session) -> list[Proyecto]:
    """Todos los proyectos, los más recientes primero."""
    return (
        db.query(Proyecto)
        .options(joinedload(Proyecto.cliente))
        .order_by(Proyecto.created_at.desc())
        .all()
    )


@dataclass(frozen=True)
class Avance:
    """Qué pasos del asistente ya tienen datos guardados."""

    terreno: set[int]
    equipo: set[int]
    layout: set[int]
    # Cotización emitida de cada proyecto: (id, número de proforma)
    cotizacion: dict[int, tuple[int, str | None]] = field(default_factory=dict)
    # Proyectos con boceto del cliente (RF-04): se retoman en su confirmación
    boceto: set[int] = field(default_factory=set)
    # Proyectos cuya última cotización se canceló
    cancelado: set[int] = field(default_factory=set)


def avance_de(db: Session, proyecto_ids: list[int]) -> Avance:
    """
    Cuáles de estos proyectos ya tienen terreno, equipo, layout o boceto.

    El estado del proyecto no alcanza para esto: pasa a "en diseño" en
    cuanto se guarda el terreno o el equipo, sin distinguir cuál. El
    Historial lo usa para retomar cada proyecto en el paso que le falta.

    Una sola consulta para todo el listado (y para un solo proyecto). Se resuelve
    aquí y no con relaciones en el modelo porque `Proyecto` es compartido:
    agregarle atributos exige acordarlo, y esto no lo justifica.
    """
    if not proyecto_ids:
        return Avance(set(), set(), set())

    def existe(modelo):
        return exists().where(modelo.proyecto_id == Proyecto.id)

    def ultima_cotizacion(columna):
        # La más reciente del proyecto (hoy se emite una sola por proyecto)
        return (
            select(columna)
            .where(Cotizacion.proyecto_id == Proyecto.id)
            .order_by(Cotizacion.created_at.desc(), Cotizacion.id.desc())
            .limit(1)
            .scalar_subquery()
        )

    # Una sola consulta: un EXISTS por paso y la última cotización, por cada proyecto pedido
    filas = db.execute(
        select(
            Proyecto.id,
            existe(Terreno),
            existe(ConfiguracionEquipo),
            existe(Layout),
            ultima_cotizacion(Cotizacion.id),
            ultima_cotizacion(Cotizacion.numero_proforma),
            existe(Boceto),
            ultima_cotizacion(Cotizacion.cancelada_at),
        ).where(Proyecto.id.in_(proyecto_ids))
    ).all()
    return Avance(
        terreno={pid for pid, t, *_ in filas if t},
        equipo={pid for pid, _, e, *_ in filas if e},
        layout={pid for pid, _, _, l, *_ in filas if l},
        cotizacion={pid: (cid, numero) for pid, _, _, _, cid, numero, *_ in filas if cid is not None},
        boceto={pid for pid, *_, b, _ in filas if b},
        cancelado={pid for pid, *_, cancelada_at in filas if cancelada_at is not None},
    )


def crear_proyecto(db: Session, datos: ProyectoCrear, usuario: Usuario) -> Proyecto:
    """
    Registra un proyecto nuevo en estado borrador.

    Se exige un cliente activo: un cliente dado de baja conserva sus
    proyectos históricos, pero no recibe proyectos nuevos.
    """
    cliente = db.get(Cliente, datos.cliente_id)
    if cliente is None:
        raise ClienteNoDisponible(f"No existe el cliente {datos.cliente_id}")
    if not cliente.activo:
        raise ClienteNoDisponible(
            f"El cliente {cliente.nombre} está dado de baja y no admite proyectos nuevos"
        )

    proyecto = Proyecto(
        nombre=datos.nombre.strip(),
        cliente_id=cliente.id,
        usuario_id=usuario.id,
        ubicacion=datos.ubicacion,
        latitud=datos.latitud,
        longitud=datos.longitud,
        notas=datos.notas,
    )
    db.add(proyecto)
    db.commit()

    # Se vuelve a leer con el cliente cargado para armar la respuesta.
    return obtener_proyecto(db, proyecto.id)


def actualizar_proyecto(db: Session, proyecto: Proyecto, datos: ProyectoActualizar) -> Proyecto:
    """
    Aplica solo los campos enviados.

    La latitud ya no cambia el layout (#109). Si el proyecto tiene un
    layout generado antes de ese cambio, su huella todavía la incluye: se
    pasa a la de hoy antes de cambiarla, para que no aparezca desactualizado.
    """
    cambios = datos.model_dump(exclude_unset=True)
    if "latitud" in cambios and cambios["latitud"] != proyecto.latitud:
        # Importado aquí: services/layout depende de este módulo
        from app.services.layout import actualizar_huella_anterior

        actualizar_huella_anterior(db, proyecto)
    for campo, valor in cambios.items():
        if isinstance(valor, str):
            valor = valor.strip() or None
        setattr(proyecto, campo, valor)

    db.commit()
    return obtener_proyecto(db, proyecto.id)


def eliminar_proyecto(db: Session, proyecto_id: int) -> bool:
    """
    Borra el proyecto con su terreno, equipo, layout, boceto y cotización.
    Devuelve False si no existe.

    Solo si la proforma no se ha enviado al cliente ni se ha despachado
    material. El proyecto y sus cotizaciones se bloquean antes de revisar:
    si otra persona la está enviando o despachando, se espera a que termine.

    Lo que cuelga del proyecto se borra en cascada en la base; las
    cotizaciones no, por eso se borran aquí con sus materiales y pagos.
    """
    proyecto = db.scalar(select(Proyecto).where(Proyecto.id == proyecto_id).with_for_update())
    if proyecto is None:
        return False

    cotizaciones = db.scalars(
        select(Cotizacion)
        .where(Cotizacion.proyecto_id == proyecto_id)
        .with_for_update(of=Cotizacion)
        .execution_options(populate_existing=True)
    ).all()
    for cotizacion in cotizaciones:
        proforma = cotizacion.numero_proforma or cotizacion.id
        if cotizacion.cancelada_at is not None:
            raise ProyectoNoEliminable(
                f"No se puede eliminar {proyecto.nombre}: la propuesta {proforma} está cancelada y queda en el historial."
            )
        if cotizacion.estado != EstadoCotizacion.COTIZADA:
            raise ProyectoNoEliminable(
                f"No se puede eliminar {proyecto.nombre}: la propuesta {proforma} ya está {cotizacion.estado.value}."
            )
        if cotizacion.enviada_at is not None:
            raise ProyectoNoEliminable(
                f"No se puede eliminar {proyecto.nombre}: la proforma {proforma} ya se envió al cliente."
            )

    for cotizacion in cotizaciones:
        db.delete(cotizacion)
    db.flush()
    db.delete(proyecto)
    db.commit()
    return True
