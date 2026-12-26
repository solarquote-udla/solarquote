"""
Boceto del cliente: RF-04 (carga y lectura) y RF-05 (confirmación).

Flujo:
  1. El Gerente carga el archivo que envió el cliente (PDF, imagen, DXF o DWG).
  2. ia-service lo interpreta: los DXF se leen directo de la geometría,
     los PDF e imágenes con la IA. Devuelve los tipos de bloque en
     notación L, A, B.
  3. Se guardan el archivo y los tipos. Un boceto nuevo reemplaza al
     anterior del mismo proyecto.
  4. En la confirmación el Gerente corrige los tipos si hace falta
     (la IA puede equivocarse) y confirma para cotizar.

La potencia (kWp) y el precio por Wp de la proforma necesitan un panel
con Wp conocido. Ese panel sale, en orden: el propio del boceto
(`panel_id`, elegido del catálogo sin depender del equipo del Paso 2,
pedido de Joseph del 4 de diciembre), el del equipo si ya se configuró
(RF-02), o si no el de referencia de 2278 × 1134 mm, este último sin Wp.
"""

from collections import Counter

from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.data.paneles_referencia import PANELES_REFERENCIA
from app.models.boceto import BloqueBoceto, Boceto
from app.models.proyecto import EstadoProyecto, Proyecto
from app.models.usuario import Usuario
from app.schemas.boceto import BloqueBocetoLeer, BocetoBloquesEditar, BocetoLeer, PanelReferencia
from app.services.calculo_layout import TOLERANCIA_DEFECTO, cumple_proporcion, proporcion_bloque
from app.services.equipo import obtener_configuracion
from app.services.ia_service import IaServiceError, interpretar_boceto
from app.services.panel_catalogo import obtener_panel as obtener_panel_catalogo
from app.services.proyecto import avanzar_a_en_diseno

# Un plano real de HEXtructure pasa los 10 MB (pedido de Joseph, 4 de diciembre).
TAMANO_MAXIMO_BYTES = 25 * 1024 * 1024

# Panel de 2278 × 1134 mm: el primero del catálogo de referencia
_REFERENCIA = PANELES_REFERENCIA[0]


class BocetoNoEditable(ValueError):
    """El proyecto ya se cotizó: su boceto queda como respaldo de la proforma."""


class PanelNoDisponible(ValueError):
    """`panel_id` no corresponde a ningún panel del catálogo."""


# Largo de bloques_boceto.etiqueta; ia-service ya recorta a esto
MAXIMO_ETIQUETA = 20


class _BloqueRecibido(BaseModel):
    etiqueta: str | None = None
    paneles_largo: int = Field(ge=1)
    paneles_ancho: int = Field(ge=1)
    repeticiones: int = Field(ge=1)
    orientacion: str = Field(pattern="^(vertical|horizontal)$")
    confianza: float | None = Field(default=None, ge=0, le=1)

    @field_validator("etiqueta", mode="before")
    @classmethod
    def _etiqueta_corta(cls, valor: object) -> str | None:
        # Revisión del PR #44: una etiqueta larga no debe descartar una lectura correcta
        if valor is None:
            return None
        texto = " ".join(str(valor).split())
        return texto[:MAXIMO_ETIQUETA].rstrip() or None


class _BloqueDibujadoRecibido(BaseModel):
    tipo: str = Field(max_length=MAXIMO_ETIQUETA)
    paneles_largo: int = Field(ge=1)
    paneles_ancho: int = Field(ge=1)
    vertices: list[tuple[float, float]] = Field(min_length=4, max_length=4)


class _EscalonadoRecibido(BaseModel):
    lineas: list[int] = Field(min_length=1)
    columnas: list[int] = Field(min_length=1)
    partes: list[tuple[int, int]] = Field(min_length=2)


class _ResultadoRecibido(BaseModel):
    formato: str = Field(pattern="^(pdf|png|jpg|dxf|dwg)$")
    metodo: str = Field(pattern="^(dxf|pdf|ia)$")
    bloques: list[_BloqueRecibido]
    advertencias: list[str] = []
    # Solo lo manda ia-service con un DXF; una versión anterior no lo trae
    dibujo: list[_BloqueDibujadoRecibido] = []
    # Una versión anterior de ia-service no lo manda
    escalonados: list[_EscalonadoRecibido] = []


def obtener_boceto(db: Session, proyecto_id: int) -> Boceto | None:
    return db.query(Boceto).filter(Boceto.proyecto_id == proyecto_id).one_or_none()


def _bloquear_proyecto(db: Session, proyecto_id: int) -> Proyecto:
    """
    Bloquea la fila del proyecto hasta el commit (revisión del PR #44).

    Dos cargas o ediciones simultáneas del mismo boceto (doble clic, dos
    pestañas, un reintento) se ejecutan una después de la otra en lugar
    de chocar contra la unicidad de `bocetos.proyecto_id`. Es el mismo
    bloqueo que toma la cotización, así que tampoco se puede cambiar el
    boceto mientras se está cotizando.
    """
    return (
        db.query(Proyecto)
        .filter(Proyecto.id == proyecto_id)
        .with_for_update()
        .populate_existing()
        .one()
    )


def _verificar_editable(proyecto: Proyecto) -> None:
    if proyecto.estado == EstadoProyecto.COTIZADO:
        raise BocetoNoEditable(
            "El proyecto ya está cotizado: su boceto queda como respaldo de la proforma y no se puede cambiar."
        )


def cargar_boceto(
    db: Session, proyecto: Proyecto, usuario: Usuario, nombre_archivo: str, contenido: bytes
) -> Boceto:
    """
    Interpreta el archivo con ia-service y lo guarda como el boceto del
    proyecto. Si ia-service falla no se guarda nada: el boceto anterior,
    si lo había, queda como estaba.
    """
    _verificar_editable(proyecto)
    nombre = (nombre_archivo or "boceto").strip()[-255:] or "boceto"

    crudo = interpretar_boceto(nombre, contenido)
    try:
        resultado = _ResultadoRecibido.model_validate(crudo)
    except ValidationError as exc:
        raise IaServiceError("El servicio de bocetos devolvió un resultado inválido.") from exc

    # El bloqueo se toma recién aquí: la lectura puede tardar un par de
    # minutos y no debe frenar mientras tanto al resto del proyecto. Por
    # eso se vuelve a verificar: pudo cotizarse mientras se leía.
    proyecto = _bloquear_proyecto(db, proyecto.id)
    _verificar_editable(proyecto)

    # Si otra carga terminó mientras tanto, esta la reemplaza: gana la última
    anterior = obtener_boceto(db, proyecto.id)
    if anterior is not None:
        db.delete(anterior)
        db.flush()

    boceto = Boceto(
        proyecto_id=proyecto.id,
        usuario_id=usuario.id,
        nombre_archivo=nombre,
        formato=resultado.formato,
        tamano_bytes=len(contenido),
        contenido=contenido,
        metodo=resultado.metodo,
        advertencias=resultado.advertencias,
        dibujo=[d.model_dump() for d in resultado.dibujo] or None,
        escalonados=[e.model_dump(mode="json") for e in resultado.escalonados] or None,
        ediciones_manuales=0,
        bloques=[
            BloqueBoceto(
                orden=i,
                etiqueta=b.etiqueta,
                paneles_largo=b.paneles_largo,
                paneles_ancho=b.paneles_ancho,
                repeticiones=b.repeticiones,
                orientacion=b.orientacion,
                confianza=b.confianza,
            )
            for i, b in enumerate(resultado.bloques)
        ],
    )
    db.add(boceto)
    avanzar_a_en_diseno(proyecto)
    try:
        db.commit()
    except IntegrityError as exc:
        # No debería pasar con el bloqueo; si pasa, que sea un 409 y no un 500
        db.rollback()
        raise BocetoNoEditable("Se estaba guardando otro boceto de este proyecto. Intenta de nuevo.") from exc
    db.refresh(boceto)
    return boceto


def _conteo_por_tamano(bloques) -> Counter:
    """Cuántos bloques hay de cada L × A, sin importar el nombre del tipo."""
    conteo: Counter = Counter()
    for b in bloques:
        conteo[(b.paneles_largo, b.paneles_ancho)] += b.repeticiones
    return conteo


def escalonados_vigentes(escalonados: list[dict], conteo: Counter) -> list[dict]:
    """
    Los escalonados cuyas partes siguen todas en la tabla. Cada parte usa un
    bloque de su tamaño, así que dos escalonados no pueden contar el mismo.
    """
    disponibles = Counter(conteo)
    vigentes = []
    for escalonado in escalonados:
        partes = Counter(tuple(p) for p in escalonado["partes"])
        if all(disponibles[tamano] >= cantidad for tamano, cantidad in partes.items()):
            disponibles -= partes
            vigentes.append(escalonado)
    return vigentes


def editar_bloques(db: Session, proyecto: Proyecto, datos: BocetoBloquesEditar) -> Boceto:
    """
    Reemplaza los tipos de bloque por los que deja el Gerente. Un tipo que
    no cambió conserva la confianza de la IA; uno corregido la pierde,
    porque ya no es lo que la IA leyó.
    """
    proyecto = _bloquear_proyecto(db, proyecto.id)
    _verificar_editable(proyecto)
    boceto = obtener_boceto(db, proyecto.id)
    if boceto is None:
        raise BocetoNoEditable("El proyecto todavía no tiene un boceto cargado.")

    def clave(b) -> tuple:
        return (b.etiqueta, b.paneles_largo, b.paneles_ancho, b.repeticiones, b.orientacion)

    confianza_de = {clave(b): b.confianza for b in boceto.bloques}
    nuevos = [
        BloqueBoceto(
            orden=i,
            etiqueta=b.etiqueta,
            paneles_largo=b.paneles_largo,
            paneles_ancho=b.paneles_ancho,
            repeticiones=b.repeticiones,
            orientacion=b.orientacion,
            confianza=confianza_de.get(clave(b)),
        )
        for i, b in enumerate(datos.bloques)
    ]
    cambio = [clave(b) for b in boceto.bloques] != [clave(b) for b in nuevos]
    if cambio:
        # Un escalonado sigue si todas sus partes siguen en la tabla; si se
        # quitó o cambió alguna, ese se cotiza por rectángulos. Corregir otro
        # bloque no lo toca (revisión de Esteban del #231); renombrar tampoco.
        if boceto.escalonados:
            boceto.escalonados = escalonados_vigentes(boceto.escalonados, _conteo_por_tamano(nuevos)) or None
        boceto.bloques.clear()
        db.flush()
        boceto.bloques.extend(nuevos)
        boceto.ediciones_manuales += 1
        db.commit()
        db.refresh(boceto)
    else:
        db.commit()  # sin cambios: solo libera el bloqueo
    return boceto


def guardar_panel(db: Session, proyecto: Proyecto, panel_id: int | None) -> Boceto:
    """
    Elige (o quita) el panel propio del boceto. `None` vuelve a dejar que
    `panel_de` caiga al del equipo o al de referencia.
    """
    proyecto = _bloquear_proyecto(db, proyecto.id)
    _verificar_editable(proyecto)
    boceto = obtener_boceto(db, proyecto.id)
    if boceto is None:
        raise BocetoNoEditable("El proyecto todavía no tiene un boceto cargado.")
    if panel_id is not None:
        panel = obtener_panel_catalogo(db, panel_id)
        if panel is None:
            raise PanelNoDisponible(f"No existe el panel {panel_id} en el catálogo.")
        # Un panel dado de baja (descontinuado) no se puede elegir de nuevo,
        # aunque siga existiendo para no romper un boceto que ya lo tenía
        # elegido antes de darlo de baja (ver `panel_de`, que sí lo resuelve).
        if not panel.activo:
            raise PanelNoDisponible(f"El panel {panel_id} está dado de baja: elige otro del catálogo.")

    boceto.panel_id = panel_id
    db.commit()
    db.refresh(boceto)
    return boceto


def panel_de(db: Session, proyecto_id: int, panel_id: int | None = None) -> PanelReferencia:
    """
    El panel propio del boceto (`panel_id`) manda si está puesto: es una
    elección explícita para este boceto en particular. Si no, el del
    equipo del Paso 2 (RF-02) y, a falta de los dos, el de referencia de
    2278 × 1134 mm, sin potencia.
    """
    if panel_id is not None:
        panel = obtener_panel_catalogo(db, panel_id)
        if panel is not None:
            return PanelReferencia(
                largo_mm=panel.largo_mm,
                ancho_mm=panel.ancho_mm,
                potencia_wp=panel.potencia_wp,
                panel_id=panel.id,
                origen="boceto",
            )
    equipo = obtener_configuracion(db, proyecto_id)
    if equipo is not None:
        return PanelReferencia(
            largo_mm=equipo.panel_largo_mm,
            ancho_mm=equipo.panel_ancho_mm,
            potencia_wp=equipo.panel_potencia_wp,
            origen="equipo",
        )
    return PanelReferencia(
        largo_mm=_REFERENCIA["largo_mm"], ancho_mm=_REFERENCIA["ancho_mm"], potencia_wp=None, origen="referencia"
    )


def a_respuesta(db: Session, boceto: Boceto) -> BocetoLeer:
    panel = panel_de(db, boceto.proyecto_id, boceto.panel_id)
    bloques = []
    for b in boceto.bloques:
        prop = proporcion_bloque(b.paneles_largo, b.paneles_ancho)
        bloques.append(
            BloqueBocetoLeer(
                etiqueta=b.etiqueta,
                paneles_largo=b.paneles_largo,
                paneles_ancho=b.paneles_ancho,
                repeticiones=b.repeticiones,
                orientacion=b.orientacion,
                confianza=b.confianza,
                paneles=b.paneles_largo * b.paneles_ancho * b.repeticiones,
                proporcion=round(prop, 3),
                en_proporcion=cumple_proporcion(prop, TOLERANCIA_DEFECTO),
            )
        )
    total = sum(b.paneles for b in bloques)
    return BocetoLeer(
        proyecto_id=boceto.proyecto_id,
        nombre_archivo=boceto.nombre_archivo,
        formato=boceto.formato,
        tamano_bytes=boceto.tamano_bytes,
        metodo=boceto.metodo,
        advertencias=list(boceto.advertencias or []),
        bloques=bloques,
        total_paneles=total,
        potencia_kwp=round(total * panel.potencia_wp / 1000, 2) if panel.potencia_wp else None,
        panel=panel,
        tolerancia_proporcion=TOLERANCIA_DEFECTO,
        ediciones_manuales=boceto.ediciones_manuales,
        dibujo=boceto.dibujo,
        bloques_escalonados=len(boceto.escalonados or []),
        created_at=boceto.created_at,
        updated_at=boceto.updated_at,
    )
