"""
Carga el catálogo, los precios y los usuarios reales de HEXtructure en
una base nueva (SQ-198).

Los datos van en un archivo JSON aparte, con el formato de
`scripts/datos_produccion.ejemplo.json`. El archivo real no se sube al
repositorio (está en .gitignore): tiene correos y precios de la empresa.
Los datos de la empresa para la proforma (razón social, RUC, dirección,
representante, banco) no van aquí: son las variables HEXTRUCTURE_* del
backend en Railway.

Qué hace, en este orden:
1. Paneles e inversores: crea los que no están (por marca y modelo). Con
   "desactivar_otros": true, los del catálogo de referencia que no
   están en el archivo quedan inactivos (no se borran).
2. Materiales: los de la fórmula ya los crean las migraciones; aquí se
   les corrige el nombre y la unidad, y se registra el precio nuevo si
   cambió (el anterior queda en el historial). Un código que no existe
   se crea, salvo que sea de la fórmula: eso indica que faltan migraciones.
3. Usuarios: crea los que no existen, con una contraseña temporal que se
   muestra una sola vez y se cambia en el primer acceso.

Por defecto solo muestra lo que haría. Con --aplicar guarda los cambios.
Si la base ya tiene clientes o cotizaciones se detiene: está pensado para
la base nueva. --base-con-datos permite seguir igual.

Uso (desde la carpeta backend/, con la DATABASE_URL de la base nueva):
    alembic upgrade head
    python -m scripts.cargar_datos_produccion datos_produccion.json
    python -m scripts.cargar_datos_produccion datos_produccion.json --aplicar
"""

import argparse
import json
import secrets
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from pydantic import BaseModel, EmailStr, Field, ValidationError, field_validator  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.database import SessionLocal  # noqa: E402
from app.core.permisos import CLAVE_GERENTE_GENERAL, CLAVE_PERSONAL_PRODUCCION  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.models.cliente import Cliente  # noqa: E402
from app.models.cotizacion import Cotizacion  # noqa: E402
from app.models.inversor import Inversor  # noqa: E402
from app.models.material import Material, PrecioMaterial  # noqa: E402
from app.models.panel import PanelCatalogo  # noqa: E402
from app.models.perfil import Perfil  # noqa: E402
from app.models.usuario import Usuario  # noqa: E402
from app.schemas.inversor import InversorCrear  # noqa: E402
from app.schemas.panel_catalogo import PanelCatalogoCrear  # noqa: E402
from app.services.material import CODIGOS_FORMULA  # noqa: E402

PENDIENTE = "COMPLETAR"
PERFILES = {"gerente": CLAVE_GERENTE_GENERAL, "produccion": CLAVE_PERSONAL_PRODUCCION}


class MaterialDatos(BaseModel):
    codigo: str = Field(min_length=1, max_length=30)
    nombre: str = Field(min_length=1, max_length=150)
    unidad: str = Field(default="unidad", min_length=1, max_length=20)
    precio: Decimal = Field(ge=0, max_digits=10, decimal_places=2)

    @field_validator("precio", mode="before")
    @classmethod
    def _precio_como_texto(cls, v: object) -> object:
        # "6.20" y 6.2 valen igual; el texto evita los redondeos del float
        if isinstance(v, float):
            return str(v)
        return v


class UsuarioDatos(BaseModel):
    nombre: str = Field(min_length=3, max_length=120)
    email: EmailStr
    perfil: str

    @field_validator("perfil")
    @classmethod
    def _perfil_conocido(cls, v: str) -> str:
        if v not in PERFILES:
            raise ValueError(f"El perfil es 'gerente' o 'produccion', no '{v}'.")
        return v


class DatosProduccion(BaseModel):
    paneles: list[PanelCatalogoCrear] = []
    inversores: list[InversorCrear] = []
    desactivar_otros: bool = False
    materiales: list[MaterialDatos] = []
    usuarios: list[UsuarioDatos] = []


@dataclass
class Resumen:
    cambios: list[str] = field(default_factory=list)
    claves: list[tuple[str, str]] = field(default_factory=list)

    def anotar(self, texto: str) -> None:
        self.cambios.append(texto)


def leer_datos(ruta: Path) -> DatosProduccion:
    texto = ruta.read_text(encoding="utf-8")
    if PENDIENTE in texto:
        faltan = [n for n, linea in enumerate(texto.splitlines(), 1) if PENDIENTE in linea]
        raise SystemExit(f"El archivo todavía tiene datos por completar (líneas {', '.join(map(str, faltan))}).")
    try:
        return DatosProduccion.model_validate(json.loads(texto))
    except json.JSONDecodeError as e:
        raise SystemExit(f"El archivo no es un JSON válido: {e}") from None
    except (ValidationError, InvalidOperation) as e:
        raise SystemExit(f"Hay datos que no pasan la validación:\n{e}") from None


def base_con_datos(db: Session) -> bool:
    return db.query(Cliente.id).first() is not None or db.query(Cotizacion.id).first() is not None


def cargar_paneles(db: Session, datos: DatosProduccion, resumen: Resumen) -> None:
    pedidos = {(p.marca, p.modelo) for p in datos.paneles}
    existentes = {(p.marca, p.modelo): p for p in db.query(PanelCatalogo).all()}
    for p in datos.paneles:
        actual = existentes.get((p.marca, p.modelo))
        if actual is None:
            db.add(PanelCatalogo(**p.model_dump()))
            resumen.anotar(f"Panel nuevo: {p.marca} {p.modelo} ({p.potencia_wp:g} Wp)")
        elif not actual.activo:
            actual.activo = True
            resumen.anotar(f"Panel reactivado: {p.marca} {p.modelo}")
    if datos.desactivar_otros:
        for clave, panel in existentes.items():
            if clave not in pedidos and panel.activo:
                panel.activo = False
                resumen.anotar(f"Panel desactivado: {panel.marca} {panel.modelo}")


def cargar_inversores(db: Session, datos: DatosProduccion, resumen: Resumen) -> None:
    pedidos = {(i.marca, i.modelo) for i in datos.inversores}
    existentes = {(i.marca, i.modelo): i for i in db.query(Inversor).all()}
    for i in datos.inversores:
        actual = existentes.get((i.marca, i.modelo))
        if actual is None:
            db.add(Inversor(**i.model_dump()))
            resumen.anotar(f"Inversor nuevo: {i.marca} {i.modelo} ({i.potencia_kw:g} kW)")
        elif not actual.activo:
            actual.activo = True
            resumen.anotar(f"Inversor reactivado: {i.marca} {i.modelo}")
    if datos.desactivar_otros:
        for clave, inversor in existentes.items():
            if clave not in pedidos and inversor.activo:
                inversor.activo = False
                resumen.anotar(f"Inversor desactivado: {inversor.marca} {inversor.modelo}")


def _precio_vigente(db: Session, material_id: int) -> PrecioMaterial | None:
    return (
        db.query(PrecioMaterial)
        .filter(PrecioMaterial.material_id == material_id, PrecioMaterial.vigente_hasta.is_(None))
        .one_or_none()
    )


def cargar_materiales(db: Session, datos: DatosProduccion, resumen: Resumen) -> None:
    ahora = datetime.now(timezone.utc)
    existentes = {m.codigo: m for m in db.query(Material).all()}
    faltan_formula = sorted(CODIGOS_FORMULA - existentes.keys())
    if faltan_formula:
        raise SystemExit(f"Faltan materiales de la fórmula ({', '.join(faltan_formula)}): corre antes alembic upgrade head.")
    sin_precio = sorted(CODIGOS_FORMULA - {m.codigo for m in datos.materiales})
    if sin_precio:
        resumen.anotar(f"Aviso: quedan con el precio de las migraciones: {', '.join(sin_precio)}")

    for m in datos.materiales:
        material = existentes.get(m.codigo)
        if material is None:
            material = Material(codigo=m.codigo, nombre=m.nombre, unidad=m.unidad)
            db.add(material)
            db.flush()
            resumen.anotar(f"Material nuevo: {m.codigo} {m.nombre}")
        else:
            if (material.nombre, material.unidad) != (m.nombre, m.unidad):
                resumen.anotar(f"Material {m.codigo}: '{material.nombre}' ({material.unidad}) pasa a '{m.nombre}' ({m.unidad})")
                material.nombre, material.unidad = m.nombre, m.unidad
            if not material.activo:
                material.activo = True
                resumen.anotar(f"Material reactivado: {m.codigo}")

        vigente = _precio_vigente(db, material.id)
        if vigente is not None and vigente.precio == m.precio:
            continue
        if vigente is not None:
            vigente.vigente_hasta = ahora
        db.add(PrecioMaterial(material_id=material.id, precio=m.precio, vigente_desde=ahora, vigente_hasta=None))
        antes = f"$ {vigente.precio}" if vigente is not None else "sin precio"
        resumen.anotar(f"Precio {m.codigo}: {antes} → $ {m.precio}")


def clave_temporal() -> str:
    """12 caracteres con letras y números, como pide la política de contraseñas."""
    while True:
        clave = secrets.token_urlsafe(9)
        if any(c.isalpha() for c in clave) and any(c.isdigit() for c in clave):
            return clave


def cargar_usuarios(db: Session, datos: DatosProduccion, resumen: Resumen) -> None:
    perfiles = {p.clave: p for p in db.query(Perfil).all()}
    for u in datos.usuarios:
        email = u.email.lower()
        if db.query(Usuario.id).filter(Usuario.email == email).first() is not None:
            resumen.anotar(f"Usuario ya existe, no se toca: {email}")
            continue
        perfil = perfiles.get(PERFILES[u.perfil])
        if perfil is None:
            raise SystemExit(f"No existe el perfil {PERFILES[u.perfil]}: corre antes alembic upgrade head.")
        clave = clave_temporal()
        db.add(
            Usuario(
                nombre=" ".join(u.nombre.split()),
                email=email,
                password_hash=hash_password(clave),
                perfil_id=perfil.id,
                activo=True,
                debe_cambiar_password=True,
            )
        )
        resumen.anotar(f"Usuario nuevo: {u.nombre} <{email}>, {perfil.nombre}")
        resumen.claves.append((email, clave))


def ejecutar(db: Session, datos: DatosProduccion, aplicar: bool) -> Resumen:
    resumen = Resumen()
    cargar_paneles(db, datos, resumen)
    cargar_inversores(db, datos, resumen)
    cargar_materiales(db, datos, resumen)
    cargar_usuarios(db, datos, resumen)
    if aplicar:
        db.commit()
    else:
        db.rollback()
        resumen.claves.clear()
    return resumen


def main() -> int:
    parser = argparse.ArgumentParser(description="Carga catálogo, precios y usuarios reales en la base nueva.")
    parser.add_argument("archivo", type=Path, help="JSON con el formato de scripts/datos_produccion.ejemplo.json")
    parser.add_argument("--aplicar", action="store_true", help="guarda los cambios; sin esto solo los muestra")
    parser.add_argument("--base-con-datos", action="store_true", help="sigue aunque la base ya tenga clientes o cotizaciones")
    args = parser.parse_args()

    datos = leer_datos(args.archivo)
    db = SessionLocal()
    try:
        if base_con_datos(db) and not args.base_con_datos:
            print("La base ya tiene clientes o cotizaciones. Si es la correcta, vuelve a correrlo con --base-con-datos.")
            return 1
        resumen = ejecutar(db, datos, args.aplicar)
    finally:
        db.close()

    print("\n".join(resumen.cambios) if resumen.cambios else "No hay nada que cambiar.")
    if not args.aplicar:
        print("\nNo se guardó nada. Revisa la lista y vuelve a correrlo con --aplicar.")
        return 0
    if resumen.claves:
        print("\nContraseñas temporales (se muestran solo esta vez; cada usuario la cambia al entrar):")
        for email, clave in resumen.claves:
            print(f"  {email}: {clave}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
