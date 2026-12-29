"""
Lógica del layout solar del proyecto (RF-03).

Une lo guardado en RF-01 (terreno y caminos) y RF-02 (equipo) con el
algoritmo puro de `calculo_layout`, y persiste el resultado.
"""

import hashlib
import json
import math
from dataclasses import asdict

from shapely.geometry import Point, Polygon
from sqlalchemy.orm import Session

from app.models.equipo import ConfiguracionEquipo
from app.models.layout import BloqueLayout, Layout
from app.models.proyecto import Proyecto
from app.models.terreno import Camino, Terreno, TipoCamino
from app.schemas.layout import (
    BloqueLeer,
    CapacidadLeer,
    InversorLayoutLeer,
    LayoutEditar,
    LayoutGenerar,
    LayoutLeer,
    TipoBloqueLeer,
    UbicacionInversor,
)
from app.services.calculo_layout import (
    Bloque,
    EdicionInvalida,
    InversorLayout,
    PASILLO_INVERSORES_DEFECTO_M,
    PanelLayout,
    ParametrosLayout,
    agrupar_por_tipo,
    asignar_inversores,
    aviso_reparto,
    construir_bloque,
    cumple_proporcion,
    electrica_inversor,
    generar_layout,
    medida_fila,
    proporcion_bloque,
    validar_bloques,
    vertices_de,
)
from app.services.equipo import analisis_inversores, obtener_configuracion
from app.services.terreno import obtener_terreno


class FaltanDatos(ValueError):
    """El proyecto no tiene terreno o equipo: no hay con qué generar."""


class LayoutNoEditable(ValueError):
    """No hay layout, o está desactualizado: editarlo no tendría sentido."""


def obtener_layout(db: Session, proyecto_id: int) -> Layout | None:
    return db.query(Layout).filter(Layout.proyecto_id == proyecto_id).one_or_none()


# Huella de las entradas


def _es_guia(camino: Camino) -> bool:
    """Interno o de mantenimiento: los bloques se pegan a él. El de acceso solo se esquiva."""
    return camino.tipo != TipoCamino.ACCESO


def _caminos_ordenados(terreno: Terreno) -> list[Camino]:
    return sorted(terreno.caminos, key=lambda c: c.id)


def _datos_huella(
    proyecto: Proyecto,
    terreno: Terreno | None,
    equipo: ConfiguracionEquipo | None,
    *,
    con_latitud: bool = False,
) -> str:
    datos = {
        "terreno": None
        if terreno is None
        else {
            "vertices": terreno.vertices,
            "orientacion_norte": terreno.orientacion_norte,
            "caminos": [c.vertices for c in sorted(terreno.caminos, key=lambda c: c.id)],
        },
        "equipo": None
        if equipo is None
        else {
            "panel": [
                equipo.panel_largo_mm,
                equipo.panel_ancho_mm,
                equipo.panel_potencia_wp,
                equipo.panel_voc_v,
                equipo.panel_vmp_v,
                equipo.angulo_montaje,
            ],
            "potencia_objetivo_kwp": equipo.potencia_objetivo_kwp,
        },
    }
    # Desde el 30 de noviembre el tipo de camino cambia el layout (los
    # bloques se pegan a los internos y de mantenimiento). Solo entra si hay
    # alguno, así la huella de un terreno sin caminos guía no cambia.
    guias = [c.vertices for c in _caminos_ordenados(terreno) if _es_guia(c)] if terreno is not None else []
    if guias:
        datos["caminos_guia"] = guias
    if con_latitud:
        datos["latitud"] = float(proyecto.latitud) if proyecto.latitud is not None else None
    serializado = json.dumps(datos, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(serializado.encode()).hexdigest()


def calcular_huella(
    proyecto: Proyecto,
    terreno: Terreno | None,
    equipo: ConfiguracionEquipo | None,
) -> str:
    """
    SHA-256 de todo lo que el algoritmo lee de la base.

    Si cualquiera de estos datos cambia después de generar, la huella
    deja de coincidir y el layout se informa como desactualizado.
    Los caminos se ordenan por id para que la huella no dependa del
    orden en que los devuelva la consulta.

    Los inversores no entran: no cambian dónde van los bloques, solo a
    qué inversor se conecta cada uno, y eso se reparte de nuevo sin
    volver a generar (`reagrupar`). La potencia objetivo sí entra: si
    cambia en el Paso 2, el layout ya no corresponde a lo pedido. La
    latitud dejó de entrar cuando se quitó el cálculo de la sombra (#109):
    ya no cambia el layout.
    """
    return _datos_huella(proyecto, terreno, equipo)


def huella_actual(db: Session, proyecto: Proyecto, guardada: str | None = None) -> str:
    """
    Huella de las entradas de hoy. Un layout generado antes del #109
    guardó la huella con la latitud: si `guardada` es esa huella y nada
    más cambió, se devuelve tal cual, para que esos layouts no aparezcan
    desactualizados solo porque la huella dejó de incluir la latitud.
    """
    terreno = obtener_terreno(db, proyecto.id)
    equipo = obtener_configuracion(db, proyecto.id)
    actual = calcular_huella(proyecto, terreno, equipo)
    if guardada is not None and guardada != actual and guardada == _datos_huella(proyecto, terreno, equipo, con_latitud=True):
        return guardada
    return actual


def actualizar_huella_anterior(db: Session, proyecto: Proyecto) -> None:
    """
    Pasa la huella de un layout anterior al #109 (calculada con la
    latitud) a la de hoy, si nada más cambió.

    Se llama justo antes de cambiar la latitud del proyecto: después ya no
    se podría reconocer, porque la huella vieja se calculó con la latitud
    que había al generar (revisión de Esteban del #112).
    """
    layout = obtener_layout(db, proyecto.id)
    if layout is None:
        return
    terreno = obtener_terreno(db, proyecto.id)
    equipo = obtener_configuracion(db, proyecto.id)
    if layout.huella == _datos_huella(proyecto, terreno, equipo, con_latitud=True):
        layout.huella = calcular_huella(proyecto, terreno, equipo)


# Generar


def generar(db: Session, proyecto: Proyecto, datos: LayoutGenerar) -> Layout:
    """
    Ejecuta el algoritmo y guarda el resultado, reemplazando el anterior.

    Lanza `FaltanDatos` si no hay terreno o equipo, y `LayoutImposible`
    (del algoritmo) si no entra ningún bloque. Ambas son errores que el
    usuario puede corregir: el router los traduce a 409 y 422.
    """
    terreno = obtener_terreno(db, proyecto.id)
    equipo = obtener_configuracion(db, proyecto.id)

    faltan = []
    if terreno is None:
        faltan.append("el terreno (pestaña Terreno)")
    if equipo is None:
        faltan.append("el panel y el inversor (pestaña Equipo)")
    if faltan:
        raise FaltanDatos(f"Antes de generar el layout define {' y '.join(faltan)}.")

    caminos = _caminos_ordenados(terreno)
    resultado = generar_layout(
        terreno.vertices,
        [c.vertices for c in caminos],
        PanelLayout(
            largo_mm=equipo.panel_largo_mm,
            ancho_mm=equipo.panel_ancho_mm,
            potencia_wp=equipo.panel_potencia_wp,
            angulo_montaje=equipo.angulo_montaje,
        ),
        ParametrosLayout(
            paneles_largo=datos.paneles_largo,
            pasillo_este_oeste_m=datos.pasillo_este_oeste_m,
            pasillo_norte_sur_m=datos.pasillo_norte_sur_m,
            tolerancia_proporcion=datos.tolerancia_proporcion,
            capacidad_deseada_kwp=datos.capacidad_deseada_kwp,
            paneles_ancho_minimo=datos.paneles_ancho_minimo,
            paneles_ancho=datos.paneles_ancho,
            separacion_largo_m=datos.separacion_paneles_largo_m,
            separacion_ancho_m=datos.separacion_paneles_ancho_m,
            pasillo_inversores_cada=datos.pasillo_inversores_cada,
            pasillo_inversores_m=datos.pasillo_inversores_m,
        ),
        orientacion_norte=terreno.orientacion_norte,
        orientacion_bloques=datos.orientacion_bloques,
        caminos_guia=[_es_guia(c) for c in caminos],
        nombres_caminos=[c.nombre for c in caminos],
    )
    asignacion = asignar_inversores(
        [(b.vertices, b.paneles) for b in resultado.bloques],
        [i.potencia_kw for i in equipo.inversores],
        resultado.angulo_norte,
    )

    layout = obtener_layout(db, proyecto.id)
    if layout is None:
        layout = Layout(proyecto_id=proyecto.id)
        db.add(layout)

    layout.paneles_largo = datos.paneles_largo
    layout.pasillo_este_oeste_m = datos.pasillo_este_oeste_m
    layout.pasillo_norte_sur_m = datos.pasillo_norte_sur_m
    layout.tolerancia_proporcion = datos.tolerancia_proporcion
    layout.capacidad_deseada_kwp = datos.capacidad_deseada_kwp
    layout.paneles_ancho_minimo = datos.paneles_ancho_minimo
    layout.paneles_ancho = datos.paneles_ancho
    layout.separacion_paneles_largo_m = datos.separacion_paneles_largo_m
    layout.separacion_paneles_ancho_m = datos.separacion_paneles_ancho_m
    layout.total_paneles = resultado.total_paneles
    layout.potencia_kwp = resultado.potencia_kwp
    layout.resumen = {
        "paneles_ancho_ideal": resultado.paneles_ancho_ideal,
        "largo_bloque_m": resultado.largo_bloque_m,
        "ancho_bloque_m": resultado.ancho_bloque_m,
        "separacion_este_oeste_m": resultado.separacion_este_oeste_m,
        "separacion_norte_sur_m": resultado.separacion_norte_sur_m,
        "area_util_m2": resultado.area_util_m2,
        "area_ocupada_m2": resultado.area_ocupada_m2,
        "capacidad": asdict(resultado.capacidad) if resultado.capacidad else None,
        "advertencias": resultado.advertencias,
        "angulo_norte": resultado.angulo_norte,
        # Sin columna propia: son parámetros más, y así no hace falta migración.
        # La que de verdad se usó: si se pidió alinear al terreno y no entró
        # ningún bloque así, se usó el norte (y el resultado lo avisa).
        "orientacion_bloques": resultado.orientacion_bloques,
        "paneles_por_orientacion": {"norte": resultado.paneles_norte, "terreno": resultado.paneles_terreno},
        "lado_menor_m": resultado.lado_menor_m,
        "separacion_paneles_ancho_m": resultado.separacion_ancho_m,
        "bloque_compacto": resultado.bloque_compacto,
        # Pasillo de inversores (17 de diciembre), sin columna propia como los demás de aquí
        "pasillo_inversores_cada": datos.pasillo_inversores_cada,
        "pasillo_inversores_m": datos.pasillo_inversores_m,
        # Advertencias que no dependen de qué bloques hay (orientación,
        # orientación, sombra). Al editar se conservan y las de los
        # bloques se recalculan.
        "advertencias_base": list(resultado.advertencias),
        # Generar de nuevo descarta las ediciones manuales
        "ediciones_manuales": 0,
    }
    layout.huella = calcular_huella(proyecto, terreno, equipo)

    # Reemplazo completo: generar de nuevo descarta los bloques anteriores.
    layout.bloques = [
        BloqueLayout(
            orden=i,
            vertices=b.vertices,
            paneles_largo=b.paneles_largo,
            paneles_ancho=b.paneles_ancho,
            proporcion=b.proporcion,
            en_proporcion=b.en_proporcion,
            inversor=inversor,
        )
        for i, (b, inversor) in enumerate(zip(resultado.bloques, asignacion))
    ]

    db.commit()
    db.refresh(layout)
    return layout


# Edición manual (SQ-64)


def _angulo_del_layout(layout: Layout) -> float:
    """
    Orientación con la que se generó el layout.

    Los layouts generados antes de SQ-64 no la guardaban; se deduce del
    primer bloque: su lado sur (de la esquina SO a la SE) apunta al este
    del marco local girado −θ.
    """
    if "angulo_norte" in layout.resumen:
        return layout.resumen["angulo_norte"]
    if not layout.bloques:
        return 0.0
    se, _, _, so = layout.bloques[0].vertices
    return -math.degrees(math.atan2(se[1] - so[1], se[0] - so[0]))


def _orientacion_del_layout(resumen: dict) -> str:
    """Los layouts del #104 guardaban el lado elegido (`lado_bloques`): eso era alinearlos al terreno."""
    if "orientacion_bloques" in resumen:
        return resumen["orientacion_bloques"]
    return "terreno" if resumen.get("lado_bloques") is not None else "norte"


def _separacion_ancho_del_layout(layout: Layout) -> float:
    """Separación entre paneles en A. Los layouts anteriores no la tenían: 0."""
    return layout.resumen.get("separacion_paneles_ancho_m", 0.0)


def _lado_menor_del_layout(layout: Layout) -> float:
    if "lado_menor_m" in layout.resumen:
        return layout.resumen["lado_menor_m"]
    return layout.resumen["ancho_bloque_m"] / layout.resumen["paneles_ancho_ideal"]


def editar_bloques(db: Session, proyecto: Proyecto, datos: LayoutEditar) -> Layout:
    """
    Reemplaza los bloques por los editados a mano y recalcula todo lo
    que depende de ellos: tipos, potencia, capacidad y eléctrica.

    Lanza `LayoutNoEditable` si no hay layout o si está desactualizado
    (editar sobre un terreno que ya cambió guardaría bloques que quizás
    ya no caben), y `EdicionInvalida` si algún bloque no se puede
    construir.
    """
    layout = obtener_layout(db, proyecto.id)
    if layout is None:
        raise LayoutNoEditable("El proyecto todavía no tiene layout generado.")
    if layout.huella != huella_actual(db, proyecto, layout.huella):
        raise LayoutNoEditable(
            "El terreno, los caminos o el equipo cambiaron después de generar "
            "el layout. Vuelve a generarlo antes de editarlo."
        )

    terreno = obtener_terreno(db, proyecto.id)
    equipo = obtener_configuracion(db, proyecto.id)

    L = layout.paneles_largo
    # La geometría se arma con los MISMOS valores que entrega la API
    # (largo_bloque_m, lado_menor_m, angulo_norte), no recalculados. La
    # pantalla valida con esos valores; si aquí se recalculara el largo a
    # precisión completa, los dos rectángulos diferirían hasta 0,5 mm,
    # justo en el borde de la tolerancia de 5 mm. Lo encontró Esteban en
    # la revisión del PR #27.
    largo_planta = layout.resumen["largo_bloque_m"]
    lado_menor = _lado_menor_del_layout(layout)
    separacion_ancho = _separacion_ancho_del_layout(layout)
    angulo = _angulo_del_layout(layout)

    # Inversores colocados a mano: dentro del terreno y uno por inversor
    ubicaciones: list[dict] | None = None
    if datos.inversores is not None:
        cantidad_inversores = len(equipo.inversores)
        vistos: set[int] = set()
        terreno_poligono = Polygon(terreno.vertices)
        for u in datos.inversores:
            if u.inversor >= cantidad_inversores:
                raise EdicionInvalida(f"El inversor {u.inversor + 1} no existe en el equipo.")
            if u.inversor in vistos:
                raise EdicionInvalida(f"El inversor {u.inversor + 1} viene dos veces.")
            if not terreno_poligono.buffer(1e-6).contains(Point(u.centro)):
                raise EdicionInvalida(f"El inversor {u.inversor + 1} quedó fuera del terreno.")
            vistos.add(u.inversor)
        ubicaciones = [{"inversor": u.inversor, "centro": [round(c, 3) for c in u.centro]} for u in datos.inversores]

    poligonos = [
        construir_bloque(
            tuple(b.origen), largo_planta, medida_fila(b.paneles_ancho, lado_menor, separacion_ancho), angulo
        )
        for b in datos.bloques
    ]
    # Un inversor no puede quedar encima de un bloque, ni un bloque encima de un inversor (revisión de Esteban del #229)
    for u in ubicaciones or []:
        if any(p.contains(Point(u["centro"])) for p in poligonos):
            raise EdicionInvalida(f"El inversor {u['inversor'] + 1} queda encima de un bloque.")

    advertencias_pasillo = validar_bloques(
        terreno.vertices,
        [c.vertices for c in terreno.caminos],
        poligonos,
        min(layout.pasillo_este_oeste_m, layout.pasillo_norte_sur_m),
        angulo,
    )

    # Cuántas ediciones hubo
    # Un bloque se identifica por su esquina SO y su A. Mover o cambiar
    # A cuenta como una edición; eliminar, también.
    clave = lambda origen, a: (round(origen[0], 2), round(origen[1], 2), a)  # noqa: E731
    previos = {clave(b.vertices[3], b.paneles_ancho) for b in layout.bloques}
    nuevos = {clave(b.origen, b.paneles_ancho) for b in datos.bloques}
    ediciones = max(len(nuevos - previos), len(previos - nuevos))

    # Recalcular
    bloques = []
    for poligono, b in zip(poligonos, datos.bloques):
        prop = proporcion_bloque(L, b.paneles_ancho)
        bloques.append(
            Bloque(
                vertices=vertices_de(poligono),
                paneles_largo=L,
                paneles_ancho=b.paneles_ancho,
                proporcion=round(prop, 3),
                en_proporcion=cumple_proporcion(prop, layout.tolerancia_proporcion),
            )
        )
    bloques, tipos = agrupar_por_tipo(bloques)
    total = sum(b.paneles for b in bloques)
    potencia = total * equipo.panel_potencia_wp / 1000

    resumen = dict(layout.resumen)
    advertencias = list(resumen.get("advertencias_base", []))
    advertencias.extend(advertencias_pasillo)

    if resumen.get("capacidad"):
        capacidad = dict(resumen["capacidad"])
        capacidad["instalada_kwp"] = round(potencia, 2)
        capacidad["remanente_kwp"] = round(capacidad["maxima_kwp"] - potencia, 2)
        if potencia < capacidad["deseada_kwp"]:
            advertencias.append(
                f"Tras la edición, la capacidad instalada ({potencia:.1f} kWp) queda por debajo "
                f"de la deseada ({capacidad['deseada_kwp']:g} kWp)."
            )
        resumen["capacidad"] = capacidad

    # Inversor de cada bloque
    # Se respeta lo que manda la pantalla (el bloque movido sigue en su
    # inversor, o el usuario lo pasó a otro). Si algún bloque viene sin
    # inversor o con uno que ya no existe, se reparte todo de nuevo.
    cantidad = len(equipo.inversores)
    pedidos = [b.inversor for b in datos.bloques]
    if all(i is not None and i < cantidad for i in pedidos):
        asignacion = pedidos
    else:
        asignacion = asignar_inversores(
            [(b.vertices, b.paneles) for b in bloques],
            [i.potencia_kw for i in equipo.inversores],
            angulo,
        )

    # Los layouts anteriores a varios inversores guardaban aquí la
    # eléctrica; ahora se calcula al leer.
    resumen.pop("electrica", None)
    resumen.update(
        area_ocupada_m2=round(sum(p.area for p in poligonos), 2),
        advertencias=advertencias,
        angulo_norte=angulo,
        lado_menor_m=lado_menor,
        ediciones_manuales=resumen.get("ediciones_manuales", 0) + ediciones,
    )
    if ubicaciones is not None:
        resumen["ubicacion_inversores"] = ubicaciones

    layout.total_paneles = total
    layout.potencia_kwp = round(potencia, 2)
    # Asignar un dict nuevo: SQLAlchemy no detecta cambios dentro del JSONB
    layout.resumen = resumen
    layout.bloques = [
        BloqueLayout(
            orden=i,
            vertices=b.vertices,
            paneles_largo=b.paneles_largo,
            paneles_ancho=b.paneles_ancho,
            proporcion=b.proporcion,
            en_proporcion=b.en_proporcion,
            inversor=inversor,
        )
        for i, (b, inversor) in enumerate(zip(bloques, asignacion))
    ]

    db.commit()
    db.refresh(layout)
    return layout


# Inversores (PR B)


def _repartir(layout: Layout, equipo: ConfiguracionEquipo) -> None:
    """Reparte todos los bloques entre los inversores del equipo, sin guardar."""
    asignacion = asignar_inversores(
        [(b.vertices, b.paneles_largo * b.paneles_ancho) for b in layout.bloques],
        [i.potencia_kw for i in equipo.inversores],
        _angulo_del_layout(layout),
    )
    for bloque, inversor in zip(layout.bloques, asignacion):
        bloque.inversor = inversor


def reagrupar(db: Session, proyecto: Proyecto) -> Layout:
    """
    "Reagrupar" del prototipo: reparte de nuevo todos los bloques entre
    los inversores, en proporción a su potencia y por sectores.

    Descarta los cambios de inversor hechos a mano. No cuenta como
    edición manual: la geometría no cambia.
    """
    layout = obtener_layout(db, proyecto.id)
    if layout is None:
        raise LayoutNoEditable("El proyecto todavía no tiene layout generado.")
    if layout.huella != huella_actual(db, proyecto, layout.huella):
        raise LayoutNoEditable(
            "El terreno, los caminos o el equipo cambiaron después de generar "
            "el layout. Vuelve a generarlo antes de reagrupar."
        )
    _repartir(layout, obtener_configuracion(db, proyecto.id))
    db.commit()
    db.refresh(layout)
    return layout


def reagrupar_si_hay_layout(db: Session, proyecto: Proyecto, equipo: ConfiguracionEquipo) -> None:
    """
    La cantidad de inversores cambió al guardar el equipo: los bloques se
    reparten entre los nuevos, para que ninguno apunte a un inversor que
    ya no existe. No hace commit: lo hace quien guarda el equipo.
    """
    layout = obtener_layout(db, proyecto.id)
    if layout is not None:
        _repartir(layout, equipo)
        # Los inversores colocados a mano eran de la lista anterior: si se quita uno y se vuelve a
        # agregar no debe aparecer en su posición vieja (revisión de Esteban del #229)
        if "ubicacion_inversores" in layout.resumen:
            resumen = dict(layout.resumen)
            resumen.pop("ubicacion_inversores")
            layout.resumen = resumen


# Respuesta


def _inversores_del_layout(layout: Layout, equipo: ConfiguracionEquipo | None) -> list[InversorLayoutLeer]:
    """Bloques, paneles y strings de cada inversor, con el equipo actual."""
    if equipo is None or not equipo.inversores:
        return []
    ultimo = len(equipo.inversores) - 1
    bloques = [0] * len(equipo.inversores)
    paneles = [0] * len(equipo.inversores)
    for b in layout.bloques:
        # Por si acaso: un número fuera de rango no debe romper la lectura
        # ni sumarse a otro inversor (en Python, lista[-1] es el último).
        # La base ya rechaza negativos (ck_bloques_layout_inversor_no_negativo).
        i = min(max(b.inversor, 0), ultimo)
        bloques[i] += 1
        paneles[i] += b.paneles_largo * b.paneles_ancho

    resultado = []
    for i, inversor in enumerate(equipo.inversores):
        kwp = paneles[i] * equipo.panel_potencia_wp / 1000
        e = electrica_inversor(
            paneles[i],
            equipo.panel_voc_v,
            equipo.panel_vmp_v,
            InversorLayout(
                vmax_v=inversor.vmax_v,
                vmin_v=inversor.vmin_v,
                mppts=inversor.mppts,
                strings_por_mppt=inversor.strings_por_mppt,
            ),
        )
        resultado.append(
            InversorLayoutLeer(
                numero=i + 1,
                marca=inversor.marca,
                modelo=inversor.modelo,
                potencia_kw=inversor.potencia_kw,
                bloques=bloques[i],
                paneles=paneles[i],
                potencia_kwp=round(kwp, 2),
                relacion_dc_ac=round(kwp / inversor.potencia_kw, 2) if inversor.potencia_kw else None,
                **asdict(e),
            )
        )
    return resultado


def a_respuesta(layout: Layout, huella: str, equipo: ConfiguracionEquipo | None) -> LayoutLeer:
    """
    Arma la respuesta. Los tipos se recalculan desde los bloques
    guardados, para que sigan siendo correctos cuando RF-05 permita
    editarlos. Los strings de cada inversor se calculan con el equipo
    actual.
    """
    # La proporción se recalcula al leer: así un layout guardado antes de
    # que la regla pasara a contarse en paneles (A = 3 · L) se muestra
    # con el criterio actual.
    bloques, tipos = agrupar_por_tipo(
        [
            Bloque(
                vertices=b.vertices,
                paneles_largo=b.paneles_largo,
                paneles_ancho=b.paneles_ancho,
                proporcion=round(proporcion_bloque(b.paneles_largo, b.paneles_ancho), 3),
                en_proporcion=cumple_proporcion(
                    proporcion_bloque(b.paneles_largo, b.paneles_ancho), layout.tolerancia_proporcion
                ),
            )
            for b in layout.bloques
        ]
    )
    resumen = layout.resumen
    # Relación DC/AC y sugerencia con los paneles que de verdad entraron
    analisis = analisis_inversores(equipo, layout.total_paneles) if equipo else None
    inversores = _inversores_del_layout(layout, equipo)
    reparto = (
        aviso_reparto(
            [i.paneles for i in inversores],
            [i.potencia_kw for i in inversores],
            equipo.panel_potencia_wp,
        )
        if equipo and inversores
        else None
    )

    return LayoutLeer(
        proyecto_id=layout.proyecto_id,
        parametros=LayoutGenerar(
            paneles_largo=layout.paneles_largo,
            pasillo_este_oeste_m=layout.pasillo_este_oeste_m,
            pasillo_norte_sur_m=layout.pasillo_norte_sur_m,
            tolerancia_proporcion=layout.tolerancia_proporcion,
            capacidad_deseada_kwp=layout.capacidad_deseada_kwp,
            paneles_ancho_minimo=layout.paneles_ancho_minimo,
            paneles_ancho=layout.paneles_ancho,
            separacion_paneles_largo_m=layout.separacion_paneles_largo_m,
            separacion_paneles_ancho_m=layout.separacion_paneles_ancho_m,
            orientacion_bloques=_orientacion_del_layout(resumen),
            pasillo_inversores_cada=resumen.get("pasillo_inversores_cada"),
            pasillo_inversores_m=resumen.get("pasillo_inversores_m", PASILLO_INVERSORES_DEFECTO_M),
        ),
        bloques=[
            BloqueLeer(
                vertices=b.vertices,
                paneles_largo=b.paneles_largo,
                paneles_ancho=b.paneles_ancho,
                paneles=b.paneles,
                proporcion=b.proporcion,
                en_proporcion=b.en_proporcion,
                tipo=b.tipo,
                inversor=fila.inversor,
            )
            for b, fila in zip(bloques, layout.bloques)
        ],
        tipos=[
            TipoBloqueLeer(
                tipo=t.tipo,
                paneles_largo=t.paneles_largo,
                paneles_ancho=t.paneles_ancho,
                repeticiones=t.repeticiones,
                paneles=t.paneles,
                proporcion=t.proporcion,
                en_proporcion=t.en_proporcion,
            )
            for t in tipos
        ],
        total_paneles=layout.total_paneles,
        potencia_kwp=layout.potencia_kwp,
        paneles_ancho_ideal=resumen["paneles_ancho_ideal"],
        largo_bloque_m=resumen["largo_bloque_m"],
        ancho_bloque_m=resumen["ancho_bloque_m"],
        separacion_este_oeste_m=resumen["separacion_este_oeste_m"],
        separacion_norte_sur_m=resumen["separacion_norte_sur_m"],
        area_util_m2=resumen["area_util_m2"],
        area_ocupada_m2=resumen["area_ocupada_m2"],
        capacidad=CapacidadLeer(**resumen["capacidad"]) if resumen["capacidad"] else None,
        inversores=inversores,
        aviso_reparto=reparto,
        inversores_sugeridos=analisis.sugeridos if analisis else 0,
        analisis_inversores=analisis,
        advertencias=resumen["advertencias"],
        angulo_norte=_angulo_del_layout(layout),
        lado_menor_m=_lado_menor_del_layout(layout),
        separacion_paneles_ancho_m=_separacion_ancho_del_layout(layout),
        bloque_compacto=cumple_proporcion(
            proporcion_bloque(layout.paneles_largo, resumen["paneles_ancho_ideal"]), layout.tolerancia_proporcion
        ),
        paneles_por_orientacion=resumen.get("paneles_por_orientacion"),
        ediciones_manuales=resumen.get("ediciones_manuales", 0),
        # Solo los de inversores que siguen en el equipo
        ubicacion_inversores=[
            UbicacionInversor(**u)
            for u in resumen.get("ubicacion_inversores", [])
            if equipo and u["inversor"] < len(equipo.inversores)
        ],
        desactualizado=layout.huella != huella,
        created_at=layout.created_at,
        updated_at=layout.updated_at,
    )
