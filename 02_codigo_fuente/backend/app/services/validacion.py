"""
Validación de materiales: RF-14 (despacho), RF-15 (recepción) y RF-16
(estado de la propuesta).

El ciclo de una propuesta avanza en un solo sentido:

    cotizada ──despacho──▶ despachada ──recepción──▶ recibida ──instalación──▶ instalada

Cada paso exige el estado anterior y bloquea la fila de la cotización
(SELECT ... FOR UPDATE) mientras lo verifica y lo guarda: dos operarios
que confirman el mismo despacho a la vez no crean dos despachos ni hacen
saltar el estado. El segundo recibe 409.

Se despachan y se reciben todos los materiales de la cotización menos la
logística. Si el lote no sale completo, la propuesta queda despachada y
lo que falta se envía en otro despacho, hasta completar lo cotizado. La
IA solo cuenta las varillas (VARILLAS_CODIGOS); la cantidad de los demás
se escribe a mano. Nunca se compara contra el catálogo actual: lo que se
valida es la propuesta tal como se emitió.
"""

import hashlib
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.fechas import ZONA_ECUADOR
from app.core.texto import escapar_comodines_ilike
from app.models.cotizacion import Cotizacion, EstadoCotizacion, MaterialCotizado
from app.models.material import Material
from app.models.proyecto import Proyecto
from app.models.usuario import Usuario
from app.models.validacion import Despacho, FotoValidacion, ItemDespacho, ItemRecepcion, Recepcion
from app.schemas.validacion import (
    MAXIMO_FOTOS,
    CotizacionAValidarLeer,
    DespachoCrear,
    DespachoLeer,
    EventoEstadoLeer,
    FotoLeer,
    ItemDespachoLeer,
    ItemRecepcionLeer,
    MaterialAValidarLeer,
    RecepcionCrear,
    RecepcionLeer,
    ValidacionLeer,
)
from app.services import ia_service
from app.services.cotizacion import CODIGO_LOGISTICA

TAMANO_MAXIMO_FOTO = 10 * 1024 * 1024
LIMITE_LISTA = 100

# Una propuesta despachada admite otro despacho mientras falte material por enviar
ESTADOS_POR_DESPACHAR = (EstadoCotizacion.COTIZADA, EstadoCotizacion.DESPACHADA)


class CotizacionNoEncontrada(LookupError):
    """No existe la cotización (404)."""


class EstadoNoPermitido(ValueError):
    """La propuesta no está en el estado que exige la operación (409)."""


class DatosNoValidos(ValueError):
    """Los datos no corresponden a la cotización o les falta algo (422)."""


class FotoNoValida(ValueError):
    """La foto no es PNG ni JPG, pesa demasiado o viene vacía. `status_code` va al usuario."""

    def __init__(self, mensaje: str, status_code: int = 415):
        super().__init__(mensaje)
        self.status_code = status_code


@dataclass(frozen=True)
class Foto:
    nombre_archivo: str
    contenido: bytes


# Utilidades


def formato_de_foto(contenido: bytes) -> str:
    """png o jpg según los primeros bytes; la extensión del archivo puede mentir."""
    if contenido.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if contenido.startswith(b"\xff\xd8\xff"):
        return "jpg"
    raise FotoNoValida("La foto debe ser una imagen JPG o PNG.")


def huella(contenido: bytes) -> str:
    return hashlib.sha256(contenido).hexdigest()


def _fecha_corta(fecha: datetime) -> str:
    return fecha.astimezone(ZONA_ECUADOR).strftime("%d/%m/%Y")


def aviso_foto_repetida(db: Session, contenido: bytes) -> str | None:
    """
    Si esta misma foto (byte por byte) ya se guardó en un despacho o una
    recepción, dice dónde. Una foto vieja no prueba nada del lote de hoy
    (revisión de Anita del 16/12).
    """
    anterior = db.scalar(
        select(FotoValidacion).where(FotoValidacion.huella == huella(contenido)).order_by(FotoValidacion.id).limit(1)
    )
    if anterior is None:
        return None
    if anterior.despacho_id:
        dueno = db.get(Despacho, anterior.despacho_id)
        etapa = "el despacho"
    else:
        dueno = db.get(Recepcion, anterior.recepcion_id)
        etapa = "la recepción"
    cotizacion = db.get(Cotizacion, dueno.cotizacion_id)
    proforma = cotizacion.numero_proforma or f"la cotización {cotizacion.id}"
    return f"Esta foto ya se subió en {etapa} de {proforma} el {_fecha_corta(anterior.created_at)}. Toma una foto nueva."


def _revisar_fotos_repetidas(db: Session, fotos: list[Foto]) -> None:
    vistas: dict[str, str] = {}
    for foto in fotos:
        clave = huella(foto.contenido)
        if clave in vistas:
            raise DatosNoValidos(f"Subiste la misma foto dos veces ({vistas[clave]} y {foto.nombre_archivo}).")
        vistas[clave] = foto.nombre_archivo
        aviso = aviso_foto_repetida(db, foto.contenido)
        if aviso:
            raise DatosNoValidos(f"{foto.nombre_archivo}: {aviso}")


def validar_foto(foto: Foto) -> str:
    if not foto.contenido:
        raise FotoNoValida(f"La foto {foto.nombre_archivo} está vacía.", status_code=422)
    if len(foto.contenido) > TAMANO_MAXIMO_FOTO:
        raise FotoNoValida(f"La foto {foto.nombre_archivo} supera el máximo de 10 MB.", status_code=413)
    return formato_de_foto(foto.contenido)


def _consulta_con_detalle():
    return select(Cotizacion).options(
        selectinload(Cotizacion.materiales).selectinload(MaterialCotizado.material),
        selectinload(Cotizacion.despachos).selectinload(Despacho.items),
        selectinload(Cotizacion.despachos).selectinload(Despacho.fotos),
        selectinload(Cotizacion.despachos).selectinload(Despacho.usuario),
        selectinload(Cotizacion.recepcion).selectinload(Recepcion.items),
        selectinload(Cotizacion.recepcion).selectinload(Recepcion.fotos),
        selectinload(Cotizacion.recepcion).selectinload(Recepcion.usuario),
        selectinload(Cotizacion.usuario),
        selectinload(Cotizacion.instalada_por),
        selectinload(Cotizacion.proyecto).selectinload(Proyecto.cliente),
    )


def obtener(db: Session, cotizacion_id: int) -> Cotizacion:
    cotizacion = db.scalar(_consulta_con_detalle().where(Cotizacion.id == cotizacion_id))
    if cotizacion is None:
        raise CotizacionNoEncontrada(f"No existe la cotización {cotizacion_id}")
    return cotizacion


def _bloquear(db: Session, cotizacion_id: int, estados: tuple[EstadoCotizacion, ...], accion: str) -> Cotizacion:
    """
    Bloquea la fila y comprueba el estado. `populate_existing` relee la
    fila aunque la sesión ya la tuviera: el estado que cuenta es el que
    quedó después de esperar el bloqueo, no el que se leyó antes.
    """
    cotizacion = db.scalar(
        select(Cotizacion)
        .where(Cotizacion.id == cotizacion_id)
        .with_for_update(of=Cotizacion)
        .execution_options(populate_existing=True)
    )
    if cotizacion is None:
        raise CotizacionNoEncontrada(f"No existe la cotización {cotizacion_id}")
    if cotizacion.cancelada_at is not None:
        raise EstadoNoPermitido(
            f"No se puede {accion}: la propuesta {cotizacion.numero_proforma or cotizacion.id} está cancelada."
        )
    if cotizacion.estado not in estados:
        raise EstadoNoPermitido(
            f"No se puede {accion}: la propuesta {cotizacion.numero_proforma or cotizacion.id} "
            f"está {cotizacion.estado.value}."
        )
    return cotizacion


def _materiales_cotizados(db: Session, cotizacion_id: int) -> dict[int, tuple[MaterialCotizado, Material]]:
    filas = db.execute(
        select(MaterialCotizado, Material)
        .join(Material, Material.id == MaterialCotizado.material_id)
        .where(MaterialCotizado.cotizacion_id == cotizacion_id)
    ).all()
    return {mc.material_id: (mc, material) for mc, material in filas}


def _ya_despachado(db: Session, cotizacion_id: int) -> dict[int, int]:
    """Cuánto salió de cada material, sumando todos los despachos de la cotización."""
    filas = db.execute(
        select(ItemDespacho.material_id, func.sum(ItemDespacho.cantidad_despachada))
        .join(Despacho, Despacho.id == ItemDespacho.despacho_id)
        .where(Despacho.cotizacion_id == cotizacion_id)
        .group_by(ItemDespacho.material_id)
    ).all()
    return {material_id: int(total) for material_id, total in filas}


def _mismos_materiales(esperados: set[int], recibidos: list[int], que: str) -> None:
    # "de " + "el despacho" debe contraerse a "del despacho" ("la recepción" no contrae).
    de_que = f"del {que[3:]}" if que.startswith("el ") else f"de {que}"
    if len(recibidos) != len(set(recibidos)):
        raise DatosNoValidos(f"Hay materiales repetidos en {que}.")
    faltan, sobran = esperados - set(recibidos), set(recibidos) - esperados
    if faltan or sobran:
        raise DatosNoValidos(
            f"Los materiales {de_que} deben ser exactamente los que faltan de la cotización "
            f"(faltan {len(faltan)}, sobran {len(sobran)})."
        )


def _guardar(db: Session) -> None:
    """Un despacho o una recepción duplicados (carrera sin bloqueo) terminan en 409."""
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise EstadoNoPermitido("La propuesta cambió mientras se registraba. Vuelve a cargarla.") from exc


# Listas


def _inicio_del_dia(dia: date) -> datetime:
    return datetime.combine(dia, time.min, tzinfo=ZONA_ECUADOR)


def _con_faltantes(db: Session, cotizaciones_ids: list[int]) -> set[int]:
    """De estas cotizaciones, las que ya tienen un despacho pero no completan lo cotizado."""
    enviados = (
        select(Despacho.cotizacion_id, ItemDespacho.material_id, func.sum(ItemDespacho.cantidad_despachada).label("total"))
        .join(ItemDespacho, ItemDespacho.despacho_id == Despacho.id)
        .where(Despacho.cotizacion_id.in_(cotizaciones_ids))
        .group_by(Despacho.cotizacion_id, ItemDespacho.material_id)
        .subquery()
    )
    return set(
        db.scalars(
            select(MaterialCotizado.cotizacion_id)
            .join(Material, Material.id == MaterialCotizado.material_id)
            .outerjoin(
                enviados,
                (enviados.c.cotizacion_id == MaterialCotizado.cotizacion_id)
                & (enviados.c.material_id == MaterialCotizado.material_id),
            )
            .where(
                MaterialCotizado.cotizacion_id.in_(cotizaciones_ids),
                Material.codigo != CODIGO_LOGISTICA,
                MaterialCotizado.cantidad > func.coalesce(enviados.c.total, 0),
            )
        )
    )


def listar(
    db: Session,
    estados: list[EstadoCotizacion],
    buscar: str | None = None,
    desde: date | None = None,
    hasta: date | None = None,
    exigir_filtro: bool = False,
) -> list[CotizacionAValidarLeer]:
    """
    Con `exigir_filtro` (despacho) no devuelve nada hasta que se busque una
    cotización o se elija un rango de fechas: con años de trabajo, la lista
    completa no le sirve a nadie (revisión de Anita del 16/12). Las fechas
    son las de emisión de la cotización, en hora de Ecuador.
    """
    buscar = buscar.strip() if buscar else None
    if exigir_filtro and not (buscar or desde or hasta):
        return []
    ultimo_despacho = (
        select(func.max(Despacho.created_at)).where(Despacho.cotizacion_id == Cotizacion.id).scalar_subquery()
    )
    consulta = (
        select(Cotizacion, ultimo_despacho)
        .where(Cotizacion.estado.in_(estados), Cotizacion.cancelada_at.is_(None))
        .order_by(Cotizacion.created_at.desc())
        .limit(LIMITE_LISTA)
    )
    if desde:
        consulta = consulta.where(Cotizacion.created_at >= _inicio_del_dia(desde))
    if hasta:
        consulta = consulta.where(Cotizacion.created_at < _inicio_del_dia(hasta + timedelta(days=1)))
    if buscar:
        patron = f"%{escapar_comodines_ilike(buscar)}%"
        consulta = consulta.where(
            or_(
                Cotizacion.cliente_nombre.ilike(patron, escape="\\"),
                Cotizacion.numero_proforma.ilike(patron, escape="\\"),
                Cotizacion.proyecto_nombre.ilike(patron, escape="\\"),
            )
        )
    filas = db.execute(consulta).all()
    incompletas = _con_faltantes(db, [c.id for c, _ in filas if c.estado == EstadoCotizacion.DESPACHADA])
    return [
        CotizacionAValidarLeer(
            cotizacion_id=c.id,
            numero_proforma=c.numero_proforma,
            cliente_nombre=c.cliente_nombre,
            proyecto_nombre=c.proyecto_nombre,
            estado=c.estado,
            created_at=c.created_at,
            fecha_despacho=fecha_despacho,
            falta_despachar=c.id in incompletas,
        )
        for c, fecha_despacho in filas
    ]


def se_despacha(codigo: str) -> bool:
    """Todo sale de planta menos la logística, que es un servicio (Santiago, 30/12)."""
    return codigo != CODIGO_LOGISTICA


def se_cuenta(codigo: str) -> bool:
    """La IA solo sabe contar varillas (VARILLAS_CODIGOS)."""
    return codigo.upper() in settings.codigos_varillas


def destino_sugerido(cotizacion: Cotizacion) -> str | None:
    """La dirección del proyecto; si el proyecto no la tiene, la del cliente."""
    proyecto = cotizacion.proyecto
    if proyecto is not None:
        if proyecto.ubicacion and proyecto.ubicacion.strip():
            return proyecto.ubicacion.strip()
        if proyecto.cliente and proyecto.cliente.direccion and proyecto.cliente.direccion.strip():
            return proyecto.cliente.direccion.strip()
    return None


# RF-14: conteo y despacho


def contar_varillas(db: Session, cotizacion_id: int, foto: Foto) -> dict:
    """
    Conteo con IA de una foto del lote. No guarda nada: el operario revisa
    el número y lo confirma junto con el despacho.
    """
    cotizacion = db.get(Cotizacion, cotizacion_id)
    if cotizacion is None:
        raise CotizacionNoEncontrada(f"No existe la cotización {cotizacion_id}")
    if cotizacion.cancelada_at is not None:
        raise EstadoNoPermitido("La propuesta está cancelada: no hay lote por contar.")
    if cotizacion.estado not in ESTADOS_POR_DESPACHAR:
        raise EstadoNoPermitido(f"La propuesta ya está {cotizacion.estado.value}: no hay lote por contar.")
    if cotizacion.estado == EstadoCotizacion.DESPACHADA and not _con_faltantes(db, [cotizacion_id]):
        raise EstadoNoPermitido("Ya se despachó todo lo cotizado: no hay lote por contar.")
    validar_foto(foto)
    conteo = ia_service.contar_varillas(foto.nombre_archivo, foto.contenido)
    return {**conteo, "foto_repetida": aviso_foto_repetida(db, foto.contenido)}


def registrar_despacho(
    db: Session, cotizacion_id: int, datos: DespachoCrear, fotos: list[Foto], usuario: Usuario
) -> Cotizacion:
    if len(fotos) != len(datos.fotos):
        raise DatosNoValidos("Cada foto debe venir con el material que muestra.")
    if len(fotos) > MAXIMO_FOTOS:
        raise DatosNoValidos(f"Se admiten hasta {MAXIMO_FOTOS} fotos por despacho.")
    formatos = [validar_foto(f) for f in fotos]

    cotizacion = _bloquear(db, cotizacion_id, ESTADOS_POR_DESPACHAR, "registrar el despacho")
    cotizados = {
        material_id: fila
        for material_id, fila in _materiales_cotizados(db, cotizacion_id).items()
        if se_despacha(fila[1].codigo)
    }
    enviados = _ya_despachado(db, cotizacion_id)
    faltan = {
        material_id: cotizado.cantidad - enviados.get(material_id, 0)
        for material_id, (cotizado, _) in cotizados.items()
        if cotizado.cantidad > enviados.get(material_id, 0)
    }
    anteriores = db.scalar(select(func.count()).select_from(Despacho).where(Despacho.cotizacion_id == cotizacion_id))
    if anteriores and not faltan:
        raise EstadoNoPermitido("Ya se despachó todo lo cotizado: no queda nada por enviar.")
    if datos.numero != anteriores + 1:
        raise EstadoNoPermitido(
            f"Esta propuesta ya tiene {anteriores} {'despacho registrado' if anteriores == 1 else 'despachos registrados'}. "
            "Vuelve a cargarla para ver lo que falta."
        )
    if not faltan:
        raise DatosNoValidos("La cotización no tiene materiales para despachar.")
    _revisar_fotos_repetidas(db, fotos)
    destino = datos.destino or destino_sugerido(cotizacion)
    if not destino:
        raise DatosNoValidos("El proyecto no tiene dirección: escribe a dónde va el material.")
    _mismos_materiales(set(faltan), [i.material_id for i in datos.items], "el despacho")
    for meta in datos.fotos:
        if meta.material_id not in faltan:
            raise DatosNoValidos("Una foto indica un material que no va en el despacho.")
    if not any(i.cantidad_despachada for i in datos.items):
        raise DatosNoValidos("Escribe cuánto se envía de al menos un material.")

    con_diferencias = any(i.cantidad_despachada != faltan[i.material_id] for i in datos.items)
    if con_diferencias and not datos.justificacion:
        raise DatosNoValidos("Hay cantidades distintas a las cotizadas: escribe la justificación antes de despachar.")

    despacho = Despacho(
        cotizacion_id=cotizacion.id,
        numero=datos.numero,
        usuario_id=usuario.id,
        encargado=usuario.nombre,
        destino=destino,
        justificacion=datos.justificacion,
        items=[
            ItemDespacho(
                material_id=i.material_id,
                codigo=cotizados[i.material_id][1].codigo,
                nombre=cotizados[i.material_id][1].nombre,
                cantidad_cotizada=cotizados[i.material_id][0].cantidad,
                cantidad_despachada=i.cantidad_despachada,
                conteo_ia=i.conteo_ia,
            )
            for i in sorted(datos.items, key=lambda i: cotizados[i.material_id][1].codigo)
        ],
        fotos=[
            FotoValidacion(
                material_id=meta.material_id,
                nombre_archivo=(foto.nombre_archivo or "foto")[:255],
                formato=formato,
                tamano_bytes=len(foto.contenido),
                contenido=foto.contenido,
                huella=huella(foto.contenido),
                conteo_ia=meta.conteo_ia,
            )
            for foto, meta, formato in zip(fotos, datos.fotos, formatos)
        ],
    )
    db.add(despacho)
    cotizacion.estado = EstadoCotizacion.DESPACHADA
    _guardar(db)
    return obtener(db, cotizacion_id)


# RF-15: recepción


def registrar_recepcion(
    db: Session,
    cotizacion_id: int,
    datos: RecepcionCrear,
    fotos: list[Foto],
    usuario: Usuario,
    guia: Foto | None = None,
) -> Cotizacion:
    """
    La guía de remisión firmada por el comprador es obligatoria: es la
    prueba de que el material llegó (CC-17, HEXtructure no va a la obra).
    """
    if guia is None:
        raise DatosNoValidos("Sube la foto de la guía de remisión firmada.")
    if len(fotos) > MAXIMO_FOTOS:
        raise DatosNoValidos(f"Se admiten hasta {MAXIMO_FOTOS} fotos por recepción.")
    formato_guia = validar_foto(guia)
    formatos = [validar_foto(f) for f in fotos]

    cotizacion = _bloquear(db, cotizacion_id, (EstadoCotizacion.DESPACHADA,), "registrar la recepción")
    _revisar_fotos_repetidas(db, [guia, *fotos])
    despachados = _ya_despachado(db, cotizacion_id)
    if not despachados:  # una despachada siempre tiene su despacho; se cubre igual
        raise EstadoNoPermitido("La propuesta no tiene un despacho registrado.")
    esperados = {
        material_id: (material, despachados.get(material_id, cotizado.cantidad))
        for material_id, (cotizado, material) in _materiales_cotizados(db, cotizacion_id).items()
        if material.codigo != CODIGO_LOGISTICA
    }
    _mismos_materiales(set(esperados), [i.material_id for i in datos.items], "la recepción")

    items = []
    for entrada in datos.items:
        material, esperada = esperados[entrada.material_id]
        recibida = entrada.cantidad_recibida
        if entrada.estado == "ok":
            if recibida is not None and recibida != esperada:
                raise DatosNoValidos(
                    f"{material.codigo}: marcaste OK pero la cantidad recibida no coincide. Márcalo como diferencia."
                )
            recibida = esperada
        elif entrada.estado == "diferencia" and recibida == esperada:
            raise DatosNoValidos(f"{material.codigo}: la cantidad recibida coincide con la esperada. Márcalo como OK.")
        items.append(
            ItemRecepcion(
                material_id=entrada.material_id,
                codigo=material.codigo,
                nombre=material.nombre,
                cantidad_esperada=esperada,
                cantidad_recibida=recibida,
                estado=entrada.estado,
                observacion=entrada.observacion,
            )
        )

    recepcion = Recepcion(
        cotizacion_id=cotizacion.id,
        usuario_id=usuario.id,
        recibido_por=datos.recibido_por,
        observaciones=datos.observaciones,
        items=sorted(items, key=lambda i: i.codigo),
        fotos=[
            FotoValidacion(
                nombre_archivo=(foto.nombre_archivo or "foto")[:255],
                formato=formato,
                tamano_bytes=len(foto.contenido),
                contenido=foto.contenido,
                huella=huella(foto.contenido),
                tipo=tipo,
            )
            for foto, formato, tipo in zip([guia, *fotos], [formato_guia, *formatos], ["guia", *["foto"] * len(fotos)])
        ],
    )
    db.add(recepcion)
    cotizacion.estado = EstadoCotizacion.RECIBIDA
    _guardar(db)
    return obtener(db, cotizacion_id)


# RF-16: instalación


def registrar_instalacion(db: Session, cotizacion_id: int, usuario: Usuario) -> Cotizacion:
    cotizacion = _bloquear(db, cotizacion_id, (EstadoCotizacion.RECIBIDA,), "marcarla como instalada")
    cotizacion.estado = EstadoCotizacion.INSTALADA
    cotizacion.instalada_at = datetime.now(timezone.utc)
    cotizacion.instalada_por_id = usuario.id
    _guardar(db)
    return obtener(db, cotizacion_id)


def obtener_foto(db: Session, cotizacion_id: int, foto_id: int) -> FotoValidacion:
    foto = db.get(FotoValidacion, foto_id)
    if foto is not None:
        despacho = db.get(Despacho, foto.despacho_id) if foto.despacho_id else None
        recepcion = db.get(Recepcion, foto.recepcion_id) if foto.recepcion_id else None
        duena = (despacho or recepcion).cotizacion_id
        if duena == cotizacion_id:
            return foto
    raise CotizacionNoEncontrada(f"La cotización {cotizacion_id} no tiene la foto {foto_id}")


# Respuestas


def _fotos(fotos: list[FotoValidacion]) -> list[FotoLeer]:
    return [FotoLeer(id=f.id, nombre_archivo=f.nombre_archivo, material_id=f.material_id, conteo_ia=f.conteo_ia) for f in fotos]


def _despacho(d: Despacho, previas: dict[int, int]) -> DespachoLeer:
    """`previas`: lo que ya había salido de cada material antes de este despacho."""
    items = [
        ItemDespachoLeer(
            material_id=i.material_id,
            codigo=i.codigo,
            nombre=i.nombre,
            cantidad_cotizada=i.cantidad_cotizada,
            cantidad_previa=previas.get(i.material_id, 0),
            cantidad_despachada=i.cantidad_despachada,
            conteo_ia=i.conteo_ia,
            diferencia=previas.get(i.material_id, 0) + i.cantidad_despachada - i.cantidad_cotizada,
        )
        for i in d.items
    ]
    return DespachoLeer(
        numero=d.numero,
        encargado=d.encargado,
        destino=d.destino,
        justificacion=d.justificacion,
        registrado_por=d.usuario.nombre,
        created_at=d.created_at,
        items=items,
        fotos=_fotos(d.fotos),
        con_diferencias=any(i.diferencia for i in items),
    )


def _despachos(c: Cotizacion) -> tuple[list[DespachoLeer], dict[int, int]]:
    """Los despachos en orden y el total que salió de cada material."""
    leidos, acumulado = [], {}
    for despacho in c.despachos:
        leidos.append(_despacho(despacho, dict(acumulado)))
        for item in despacho.items:
            acumulado[item.material_id] = acumulado.get(item.material_id, 0) + item.cantidad_despachada
    return leidos, acumulado


def _recepcion(r: Recepcion) -> RecepcionLeer:
    items = [
        ItemRecepcionLeer(
            material_id=i.material_id,
            codigo=i.codigo,
            nombre=i.nombre,
            cantidad_esperada=i.cantidad_esperada,
            cantidad_recibida=i.cantidad_recibida,
            estado=i.estado,
            observacion=i.observacion,
            diferencia=None if i.cantidad_recibida is None else i.cantidad_recibida - i.cantidad_esperada,
        )
        for i in r.items
    ]
    return RecepcionLeer(
        recibido_por=r.recibido_por,
        observaciones=r.observaciones,
        registrado_por=r.usuario.nombre,
        created_at=r.created_at,
        items=items,
        guia=next(iter(_fotos([f for f in r.fotos if f.tipo == "guia"])), None),
        fotos=_fotos([f for f in r.fotos if f.tipo != "guia"]),
        revisados=sum(1 for i in items if i.estado != "pendiente"),
        diferencias=sum(1 for i in items if i.estado == "diferencia"),
        pendientes=sum(1 for i in items if i.estado == "pendiente"),
    )


def linea_de_tiempo(c: Cotizacion) -> list[EventoEstadoLeer]:
    """Las cuatro etapas, en orden, con la fecha y el responsable de las alcanzadas."""
    primero = c.despachos[0] if c.despachos else None
    etapas = [
        (EstadoCotizacion.COTIZADA, c.created_at, c.usuario.nombre if c.usuario else None),
        (EstadoCotizacion.DESPACHADA, primero.created_at if primero else None, primero.encargado if primero else None),
        (EstadoCotizacion.RECIBIDA, c.recepcion.created_at if c.recepcion else None,
         c.recepcion.recibido_por if c.recepcion else None),
        (EstadoCotizacion.INSTALADA, c.instalada_at, c.instalada_por.nombre if c.instalada_por else None),
    ]
    return [
        EventoEstadoLeer(estado=estado, alcanzado=fecha is not None, fecha=fecha, responsable=responsable)
        for estado, fecha, responsable in etapas
    ]


def a_respuesta(c: Cotizacion) -> ValidacionLeer:
    despachos, despachadas = _despachos(c)
    materiales = sorted(
        (
            MaterialAValidarLeer(
                material_id=m.material_id,
                codigo=m.material.codigo,
                nombre=m.material.nombre,
                unidad=m.material.unidad,
                cantidad=m.cantidad,
                se_despacha=se_despacha(m.material.codigo),
                se_cuenta=se_cuenta(m.material.codigo),
                se_recibe=m.material.codigo != CODIGO_LOGISTICA,
                despachada=despachadas.get(m.material_id, 0),
                falta_despachar=(
                    max(0, m.cantidad - despachadas.get(m.material_id, 0)) if se_despacha(m.material.codigo) else 0
                ),
            )
            for m in c.materiales
        ),
        key=lambda m: m.codigo,
    )
    return ValidacionLeer(
        cotizacion_id=c.id,
        numero_proforma=c.numero_proforma,
        cliente_nombre=c.cliente_nombre,
        proyecto_nombre=c.proyecto_nombre,
        estado=c.estado,
        cancelada_at=c.cancelada_at,
        created_at=c.created_at,
        materiales=materiales,
        despachos=despachos,
        recepcion=_recepcion(c.recepcion) if c.recepcion else None,
        linea_tiempo=linea_de_tiempo(c),
        destino_sugerido=destino_sugerido(c),
    )
