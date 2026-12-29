/**
 * Asistente, Paso 3: layout (RF-03).
 *
 * El plano con los bloques a la izquierda y, a la derecha, el resumen, la
 * planta, los bloques y los inversores. Se eligen L, A, la capacidad y los
 * dos pasillos; el backend distribuye los
 * bloques y devuelve todo calculado: esta pantalla no recalcula ninguna
 * cifra.
 *
 * Simplificado el 2 de diciembre (sin caminos, edición a mano ni detalle
 * eléctrico; las separaciones y la tolerancia las pone el backend) y el 6
 * de diciembre: sin ayudas en los campos, "Solo bloques completos" en vez
 * de "A mínimo", la orientación la elige el backend (la que más paneles
 * ubica), si un bloque es compacto lo dice solo la tabla, y los inversores
 * son solo la lista.
 *
 * 9 de diciembre: sin la casilla, los bloques siempre son completos
 * (nunca cortos) y los pasillos parten en 1,5 m.
 *
 * 13 de diciembre: A se llena solo con 3 × L y queda bloqueado, como el
 * panel del catálogo en el Paso 2. Con "Ingresar a mano" se escribe otro.
 *
 * 17 de diciembre (Santi): los pasillos parten en 1 m, y donde van los
 * inversores el pasillo entre columnas es más ancho (3 m), cada tantas
 * columnas según el proyecto. Por defecto no hay ninguno.
 *
 * 17 de diciembre (Santi): vuelve "Mover bloques a mano" en el Plano. Se
 * arrastran o se quitan bloques en un borrador; los que no se pueden
 * guardar salen en rojo con el motivo, y al guardar el backend los vuelve
 * a validar.
 */

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { BarraPaso } from "@/components/BarraPaso";
import { EncabezadoProyecto } from "@/components/EncabezadoProyecto";
import { rutaPaso } from "@/components/asistente";
import { MapaLayout } from "@/components/MapaLayout";
import { PestanasPlano3D } from "@/components/PestanasPlano3D";
import { VistaLayout } from "@/components/VistaLayout";
import { useCambiosSinGuardar } from "@/hooks/useCambiosSinGuardar";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAvisos } from "@/hooks/useAvisos";
import { mensajeDeError } from "@/services/api";
import { obtenerEquipo } from "@/services/equipo";
import { generarLayout, guardarBloques, obtenerLayout } from "@/services/layout";
import { obtenerProyecto } from "@/services/proyectos";
import { obtenerTerreno } from "@/services/terreno";
import {
  TipoCamino,
  type ConfiguracionEquipo,
  type Layout,
  type LayoutGenerar,
  type Proyecto,
  type Terreno,
} from "@/types/api";
import { aCompacto } from "@/utils/bloque";
import { dentroDePoligono, redondearMm, validarBloques, verticesBloque, type BloqueEdicion, type GeometriaLayout } from "@/utils/edicionLayout";
import { formatoCantidad } from "@/utils/dinero";

const CAMPO =
  "w-full rounded-lg border border-acero-300 px-3 py-2 text-sm focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500";

// A vacío = bloque compacto (A = 3 × L).
const PARAMETROS_DEFECTO = {
  L: "4",
  A: "",
  // Pasillo entre columnas de bloques (separación este-oeste) y entre
  // bloques de una misma columna (norte-sur), en metros. 1 m, lo normal
  // según Santi (17 de diciembre).
  pasilloColumnas: "1",
  pasilloDentro: "1",
  // Pasillo de inversores: cada cuántas columnas ("" = ninguno) y su ancho
  inversoresCada: "",
  pasilloInversores: "3",
  kwp: "",
};
type Parametros = typeof PARAMETROS_DEFECTO;

/** Igual que PANELES_LARGO_MAXIMO y PANELES_ANCHO_MAXIMO del backend. */
const L_MAXIMO = 40;
const A_MAXIMO = 500;
/** Igual que el límite de los pasillos en schemas/layout.py. */
const PASILLO_MAXIMO = 20;
/** Igual que el máximo de pasillo_inversores_cada en schemas/layout.py. */
const INVERSORES_CADA_MAXIMO = 50;

/**
 * Parámetros del formulario. La capacidad deseada parte de la potencia
 * objetivo del Paso 2 si no hay layout o si el layout quedó desactualizado
 * (por ejemplo, porque esa potencia cambió); si no, de la del layout.
 */
function desdeLayout(l: Layout | null, objetivoKwp: number | null = null): Parametros {
  const objetivo = objetivoKwp == null ? "" : String(objetivoKwp);
  if (!l) return { ...PARAMETROS_DEFECTO, kwp: objetivo };
  const usarObjetivo = l.desactualizado && objetivoKwp != null;
  return {
    L: String(l.parametros.paneles_largo),
    A: l.parametros.paneles_ancho == null ? "" : String(l.parametros.paneles_ancho),
    pasilloColumnas: String(l.parametros.pasillo_este_oeste_m),
    pasilloDentro: String(l.parametros.pasillo_norte_sur_m),
    inversoresCada: l.parametros.pasillo_inversores_cada == null ? "" : String(l.parametros.pasillo_inversores_cada),
    pasilloInversores: String(l.parametros.pasillo_inversores_m ?? 3),
    kwp: usarObjetivo
      ? objetivo
      : l.parametros.capacidad_deseada_kwp == null
        ? ""
        : String(l.parametros.capacidad_deseada_kwp),
  };
}

/** Número desde texto, aceptando coma decimal. Vacío → null. */
function aNumero(valor: string): number | null {
  const limpio = valor.trim().replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : Number.NaN;
}

/** La tolerancia y las separaciones no se envían: el backend usa las de HEXtructure. Tampoco se elige la orientación. */
function aPeticion(p: Parametros): { datos: LayoutGenerar } | { error: string } {
  const largo = aNumero(p.L);
  const ancho = aNumero(p.A);
  const pasilloColumnas = aNumero(p.pasilloColumnas);
  const pasilloDentro = aNumero(p.pasilloDentro);
  const inversoresCada = aNumero(p.inversoresCada);
  const pasilloInversores = aNumero(p.pasilloInversores);
  const kwp = aNumero(p.kwp);

  if (largo === null || !Number.isInteger(largo) || largo < 2 || largo > L_MAXIMO || largo % 2)
    return { error: `Revisa L: debe ser un número par entre 2 y ${L_MAXIMO}.` };
  if (ancho !== null && (!Number.isInteger(ancho) || ancho < 1 || ancho > A_MAXIMO))
    return { error: `Revisa A: debe ser un número entero entre 1 y ${A_MAXIMO}, o dejarse vacío para el bloque compacto.` };
  for (const [valor, nombre] of [
    [pasilloColumnas, "el pasillo entre columnas"],
    [pasilloDentro, "el pasillo dentro de la columna"],
  ] as const) {
    if (valor === null || Number.isNaN(valor) || valor < 0 || valor > PASILLO_MAXIMO)
      return { error: `Revisa ${nombre}: debe ser un número entre 0 y ${PASILLO_MAXIMO} m.` };
  }
  if (inversoresCada !== null) {
    if (!Number.isInteger(inversoresCada) || inversoresCada < 1 || inversoresCada > INVERSORES_CADA_MAXIMO)
      return { error: `Revisa cada cuántas columnas va el pasillo de inversores: un número entero entre 1 y ${INVERSORES_CADA_MAXIMO}, o vacío si no hay.` };
    // Al menos 1 m y no más angosto que el pasillo normal (revisión de Esteban del #202)
    const minimo = Math.max(1, pasilloColumnas ?? 1);
    if (pasilloInversores === null || Number.isNaN(pasilloInversores) || pasilloInversores < minimo || pasilloInversores > PASILLO_MAXIMO)
      return {
        error: `Revisa el ancho del pasillo de inversores: entre ${numero(minimo)} y ${PASILLO_MAXIMO} m (no puede ser más angosto que el pasillo entre columnas).`,
      };
  }
  if (kwp !== null && Number.isNaN(kwp)) return { error: "Revisa la capacidad deseada: debe ser un número en kWp." };
  return {
    datos: {
      paneles_largo: largo,
      paneles_ancho: ancho,
      pasillo_este_oeste_m: pasilloColumnas as number,
      pasillo_norte_sur_m: pasilloDentro as number,
      pasillo_inversores_cada: inversoresCada,
      // Sin pasillo de inversores el ancho no importa: se manda el de siempre
      pasillo_inversores_m: inversoresCada !== null ? (pasilloInversores as number) : 3,
      capacidad_deseada_kwp: kwp,
      // Siempre bloques completos, nunca cortos (revisión del 9 de diciembre): A mínimo = A
      paneles_ancho_minimo: ancho ?? aCompacto(largo),
      // La orientación ya no se elige: el backend usa la que más paneles ubica (revisión del 6 de diciembre)
      orientacion_bloques: "mejor",
    },
  };
}

const numero = (v: number, decimales = 2) =>
  new Intl.NumberFormat("es-EC", { maximumFractionDigits: decimales }).format(v);

function Tarjeta({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-acero-200 bg-superficie p-5">
      <h2 className="text-sm font-semibold text-acero-700">{titulo}</h2>
      {children}
    </div>
  );
}

function Fila({ nombre, valor }: { nombre: string; valor: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <dt className="text-acero-500">{nombre}</dt>
      <dd className="text-right font-medium text-acero-800">{valor}</dd>
    </div>
  );
}

function Entrada({ etiqueta, ayuda, children }: { etiqueta: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-medium text-acero-600">
      {etiqueta}
      <div className="mt-1">{children}</div>
      {ayuda && <span className="mt-1 block font-normal text-acero-400">{ayuda}</span>}
    </label>
  );
}

/**
 * Inversores del Paso 2 frente a los paneles que entraron en el layout:
 * cuántos son, la relación DC/AC con su cuenta y qué significa. Sin
 * strings ni reparto por bloque (revisión del 2 de diciembre). Si los
 * bloques dejan a un inversor fuera de 1 a 1,3, va en rojo (revisión
 * del 13 de diciembre).
 */
function TarjetaInversores({ layout }: { layout: Layout }) {
  // Inversores iguales en una sola línea: "2 × Huawei SUN2000 de 160 kW"
  const grupos = new Map<string, { texto: string; cantidad: number }>();
  for (const inv of layout.inversores) {
    const texto = `${inv.marca} ${inv.modelo} de ${numero(inv.potencia_kw, 1)} kW`;
    const grupo = grupos.get(texto);
    if (grupo) grupo.cantidad += 1;
    else grupos.set(texto, { texto, cantidad: 1 });
  }
  return (
    <Tarjeta titulo="Inversores">
      <ul className="mt-3 space-y-1 text-sm text-acero-800">
        {[...grupos.values()].map((g) => (
          <li key={g.texto}>
            {g.cantidad} × {g.texto}
          </li>
        ))}
      </ul>
      {layout.aviso_reparto && (
        <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {layout.aviso_reparto}
        </p>
      )}
    </Tarjeta>
  );
}

/**
 * Los dos pasillos (pedido del 28 de noviembre; backend en el #114): entre
 * una columna de bloques y la siguiente, y entre bloques de la misma
 * columna. Se nombran por lo que separan y no por un punto cardinal,
 * porque alineados al terreno las columnas giran con el terreno. El
 * dibujo usa los mismos colores que la ayuda de cada campo.
 */
function CamposPasillos({
  columnas,
  dentro,
  inversoresCada,
  inversoresAncho,
  onColumnas,
  onDentro,
  onInversoresCada,
  onInversoresAncho,
}: {
  columnas: string;
  dentro: string;
  inversoresCada: string;
  inversoresAncho: string;
  onColumnas: (valor: string) => void;
  onDentro: (valor: string) => void;
  onInversoresCada: (valor: string) => void;
  onInversoresAncho: (valor: string) => void;
}) {
  return (
    <fieldset className="rounded-lg border border-acero-200 p-3 sm:col-span-3">
      <legend className="px-1 text-xs font-medium text-acero-600">Pasillos</legend>
      <div className="flex items-start gap-3">
        <svg viewBox="0 0 80 92" className="h-24 w-20 shrink-0" role="img" aria-label="Dibujo de los dos pasillos">
          {[
            [6, 8],
            [6, 52],
            [46, 8],
            [46, 52],
          ].map(([x, y]) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="28" height="34" rx="2" className="fill-solar-100 stroke-solar-500" strokeWidth="1" />
          ))}
          <line x1="35" y1="25" x2="45" y2="25" className="stroke-amber-500" strokeWidth="2.5" />
          <line x1="20" y1="43" x2="20" y2="51" className="stroke-sky-500" strokeWidth="2.5" />
        </svg>
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-acero-600">
            Pasillo entre columnas (m)
            <input className={`mt-1 ${CAMPO}`} inputMode="decimal" aria-label="Pasillo entre columnas (m)" value={columnas} onChange={(e) => onColumnas(e.target.value)} />
            <span className="mt-1 flex items-center gap-1.5 font-normal text-acero-400">
              <span className="inline-block h-2 w-3 rounded-sm bg-amber-500" aria-hidden="true" />
              De una columna de bloques a la siguiente
            </span>
          </label>
          <label className="block text-xs font-medium text-acero-600">
            Pasillo dentro de la columna (m)
            <input className={`mt-1 ${CAMPO}`} inputMode="decimal" aria-label="Pasillo dentro de la columna (m)" value={dentro} onChange={(e) => onDentro(e.target.value)} />
            <span className="mt-1 flex items-center gap-1.5 font-normal text-acero-400">
              <span className="inline-block h-2 w-3 rounded-sm bg-sky-500" aria-hidden="true" />
              Entre bloques de la misma columna
            </span>
          </label>
          <label className="block text-xs font-medium text-acero-600">
            Pasillo de inversores
            <select
              className={`mt-1 ${CAMPO}`}
              aria-label="Pasillo de inversores"
              value={inversoresCada}
              onChange={(e) => onInversoresCada(e.target.value)}
            >
              <option value="">Ninguno</option>
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={String(n)}>
                  {n === 1 ? "Después de cada columna" : `Cada ${n} columnas`}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-acero-600">
            Ancho del pasillo de inversores (m)
            <input
              className={`mt-1 ${CAMPO} disabled:opacity-50`}
              inputMode="decimal"
              aria-label="Ancho del pasillo de inversores (m)"
              value={inversoresAncho}
              disabled={inversoresCada === ""}
              onChange={(e) => onInversoresAncho(e.target.value)}
            />
          </label>
        </div>
      </div>
    </fieldset>
  );
}

export function LayoutPage() {
  const { proyectoId: parametro } = useParams();
  const proyectoId = Number(parametro);
  const idValido = Number.isInteger(proyectoId) && proyectoId > 0;

  const [proyecto, setProyecto] = useState<Proyecto | null>(null);
  const [terreno, setTerreno] = useState<Terreno | null>(null);
  const [equipo, setEquipo] = useState<ConfiguracionEquipo | null>(null);
  const [layout, setLayout] = useState<Layout | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  const [parametros, setParametros] = useState<Parametros>(PARAMETROS_DEFECTO);
  const [anchoManual, setAnchoManual] = useState(false);
  const [generando, setGenerando] = useState(false);
  const avisos = useAvisos();
  const setError = avisos.error;
  const unaVez = useAccionUnica();
  const navegar = useNavigate();

  // Mover bloques a mano: borrador hasta guardar (null = no se está editando)
  const [edicion, setEdicion] = useState<BloqueEdicion[] | null>(null);
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const [guardandoBloques, setGuardandoBloques] = useState(false);
  const origenArrastre = useRef<[number, number] | null>(null);
  // Inversores movidos a mano mientras se edita (Lenin, 23 de diciembre): número → centro
  const [inversoresEdicion, setInversoresEdicion] = useState<Record<number, [number, number]>>({});
  const origenInversor = useRef<[number, number] | null>(null);

  // A sugerido mientras A está vacío: 3 × L, el bloque compacto
  const largoEscrito = aNumero(parametros.L);
  const largoValido =
    largoEscrito !== null && Number.isInteger(largoEscrito) && largoEscrito >= 2 && largoEscrito % 2 === 0
      ? largoEscrito
      : null;
  const aCompactoTexto = largoValido ? String(aCompacto(largoValido)) : undefined;

  useEffect(() => {
    if (!idValido) return;
    let cancelado = false;

    Promise.all([
      obtenerProyecto(proyectoId),
      obtenerTerreno(proyectoId),
      obtenerEquipo(proyectoId),
      obtenerLayout(proyectoId),
    ])
      .then(([p, t, e, l]) => {
        if (cancelado) return;
        setProyecto(p);
        setTerreno(t);
        setEquipo(e);
        setLayout(l);
        setParametros(desdeLayout(l, e?.potencia_objetivo_kwp ?? null));
        setAnchoManual(l?.parametros.paneles_ancho != null);
      })
      .catch((e) => {
        if (!cancelado) setErrorCarga(mensajeDeError(e, "No se pudo cargar el proyecto"));
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });

    return () => {
      cancelado = true;
    };
  }, [idValido, proyectoId]);

  function actualizar(campo: keyof Parametros, valor: string) {
    setParametros((p) => ({ ...p, [campo]: valor }));
  }

  /** A a mano parte del 3 × L que se estaba viendo; volver a lo automático lo deja vacío (3 × L). */
  function cambiarAnchoManual(manual: boolean) {
    setAnchoManual(manual);
    actualizar("A", manual ? (aCompactoTexto ?? "") : "");
  }

  async function generar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);

    const resultado = aPeticion(parametros);
    if ("error" in resultado) {
      setError(resultado.error);
      return;
    }

    setGenerando(true);
    try {
      const nuevo = await generarLayout(proyectoId, resultado.datos);
      setLayout(nuevo);
      setEdicion(null);
      setSeleccionado(null);
      setParametros(desdeLayout(nuevo, equipo?.potencia_objetivo_kwp ?? null));
      setAnchoManual(nuevo.parametros.paneles_ancho != null);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo generar el layout"));
    } finally {
      setGenerando(false);
    }
  }

  function empezarEdicion() {
    if (!layout) return;
    // El cuarto vértice es la esquina suroeste, la que guarda el backend
    setEdicion(layout.bloques.map((b, i) => ({ clave: i, origen: b.vertices[3], paneles_ancho: b.paneles_ancho })));
    setInversoresEdicion(Object.fromEntries((layout.ubicacion_inversores ?? []).map((u) => [u.inversor, u.centro])));
    setSeleccionado(null);
  }

  function descartarEdicion() {
    setEdicion(null);
    setInversoresEdicion({});
    setSeleccionado(null);
  }

  function quitarSeleccionado() {
    setEdicion((lista) => (lista && lista.length > 1 ? lista.filter((b) => b.clave !== seleccionado) : lista));
    setSeleccionado(null);
  }

  async function guardarEdicion() {
    if (!edicion || !layout) return;
    setGuardandoBloques(true);
    setError(null);
    try {
      const bloques = edicion.map((b) => ({
        origen: redondearMm(b.origen),
        paneles_ancho: b.paneles_ancho,
        inversor: layout.bloques[b.clave].inversor,
      }));
      // Los inversores viajan solo si se movieron; si no, el backend conserva los que había
      const nuevo = inversoresMovidos
        ? await guardarBloques(
            proyectoId,
            bloques,
            Object.entries(inversoresEdicion).map(([k, centro]) => ({ inversor: Number(k), centro: redondearMm(centro) })),
          )
        : await guardarBloques(proyectoId, bloques);
      setLayout(nuevo);
      setEdicion(null);
      setInversoresEdicion({});
      setSeleccionado(null);
      avisos.exito("Bloques guardados.");
    } catch (e) {
      setError(mensajeDeError(e, "No se pudieron guardar los bloques"));
    } finally {
      setGuardandoBloques(false);
    }
  }

  // Render

  // Punto del Paso 1: con él, el layout se ve sobre la imagen satelital
  const ubicacion =
    proyecto && proyecto.latitud !== null && proyecto.longitud !== null
      ? { latitud: proyecto.latitud, longitud: proyecto.longitud }
      : null;

  // Lo que se perdería al salir: parámetros cambiados sin volver a generar
  // y los datos del proyecto en edición.
  const parametrosCambiados =
    JSON.stringify(aPeticion(parametros)) !==
    JSON.stringify(aPeticion(desdeLayout(layout, equipo?.potencia_objetivo_kwp ?? null)));
  const guardados = Object.fromEntries((layout?.ubicacion_inversores ?? []).map((u) => [u.inversor, u.centro]));
  const inversoresMovidos =
    edicion !== null &&
    (Object.keys(inversoresEdicion).length !== Object.keys(guardados).length ||
      Object.entries(inversoresEdicion).some(([k, [x, y]]) => {
        const antes = guardados[Number(k)];
        return !antes || Math.abs(antes[0] - x) > 0.0005 || Math.abs(antes[1] - y) > 0.0005;
      }));
  const edicionCambiada =
    edicion !== null &&
    layout !== null &&
    (inversoresMovidos ||
      edicion.length !== layout.bloques.length ||
      edicion.some((b) => {
        const [x, y] = layout.bloques[b.clave].vertices[3];
        return Math.abs(b.origen[0] - x) > 0.0005 || Math.abs(b.origen[1] - y) > 0.0005;
      }));
  useCambiosSinGuardar(parametrosCambiados || edicionCambiada);

  if (!idValido) {
    return <p className="text-sm text-red-600">El identificador del proyecto no es válido.</p>;
  }
  if (cargando) {
    return <p className="text-sm text-acero-500">Cargando proyecto…</p>;
  }
  if (errorCarga || !proyecto) {
    return (
      <div className="mx-auto max-w-2xl">
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {errorCarga ?? "No se encontró el proyecto."}
        </p>
        <Link to="/consultas/proyectos" className="mt-4 inline-block text-sm text-solar-700 hover:underline">
          Volver a Proyectos en curso
        </Link>
      </div>
    );
  }

  const faltaTerreno = terreno === null;
  const faltaEquipo = equipo === null;
  const puedeGenerar = !faltaTerreno && !faltaEquipo;
  // Los caminos ya no se agregan; solo se dibujan los de proyectos anteriores
  const caminos = terreno?.caminos ?? [];
  const geometria: GeometriaLayout | null = layout
    ? {
        largo_m: layout.largo_bloque_m,
        lado_menor_m: layout.lado_menor_m,
        separacion_ancho_m: layout.separacion_paneles_ancho_m,
        angulo_norte: layout.angulo_norte,
      }
    : null;
  const problemas =
    edicion && geometria && terreno ? validarBloques(edicion, geometria, terreno.vertices, caminos.map((c) => c.vertices)) : new Map<number, string>();
  const bloquesDibujo =
    edicion && geometria && layout
      ? edicion.map((b) => ({
          ...layout.bloques[b.clave],
          clave: b.clave,
          vertices: verticesBloque(b, geometria),
          problema: problemas.get(b.clave),
        }))
      : (layout?.bloques ?? []).map((b, i) => ({ ...b, clave: i }));
  // Un inversor colocado a mano no puede quedar encima de un bloque (revisión de Esteban del #229)
  const inversoresConProblema = new Set(
    edicion
      ? Object.entries(inversoresEdicion)
          .filter(([, centro]) => bloquesDibujo.some((b) => dentroDePoligono(centro, b.vertices)))
          .map(([k]) => Number(k))
      : [],
  );
  const motivosRojo = [
    ...new Set([...problemas.values(), ...(inversoresConProblema.size ? ["Un inversor queda encima de un bloque"] : [])]),
  ].map((m) => m.toLowerCase());
  const capacidad = layout?.capacidad ?? null;
  // Qué bloques van a cada inversor, con su color del Paso 2 (revisión del 7 de diciembre)
  const inversoresLeyenda = (layout?.inversores ?? []).map((i) => ({ numero: i.numero, bloques: i.bloques, paneles: i.paneles }));
  // Si un bloque es compacto lo dice la tabla: los layouts generados antes del
  // 6 de diciembre todavía traen ese aviso guardado y no se repite
  const avisosLayout = (layout?.advertencias ?? []).filter((a) => !/no (son|es) compacto/.test(a));

  return (
    <div className="mx-auto max-w-7xl">
      <EncabezadoProyecto paso={3} proyecto={proyecto} />

      {!puedeGenerar && (
        <div className="mt-4 rounded-lg border border-solar-200 bg-solar-50 px-4 py-3 text-sm text-solar-900">
          Para generar el layout falta definir
          {faltaTerreno && (
            <>
              {" "}
              <Link to={rutaPaso(proyecto.id, 1)} className="font-semibold underline">
                el terreno
              </Link>
            </>
          )}
          {faltaTerreno && faltaEquipo && " y"}
          {faltaEquipo && (
            <>
              {" "}
              <Link to={rutaPaso(proyecto.id, 2)} className="font-semibold underline">
                el panel y el inversor
              </Link>
            </>
          )}
          .
        </div>
      )}

      {layout?.desactualizado && (
        <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Cambiaste el terreno o el equipo después de generar este layout: vuelve a generarlo.
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        {/* Parámetros y plano */}
        <div className="space-y-5 lg:col-span-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void unaVez("generar", () => generar(e));
            }}
            className="rounded-xl border border-acero-200 bg-superficie p-5"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <Entrada etiqueta="Paneles en el largo (L)">
                <input className={CAMPO} inputMode="numeric" aria-label="Paneles en el largo (L)" value={parametros.L} onChange={(e) => actualizar("L", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="Paneles en el ancho (A)">
                <input
                  className={`${CAMPO} disabled:cursor-not-allowed disabled:bg-acero-100 disabled:text-acero-500`}
                  inputMode="numeric"
                  aria-label="Paneles en el ancho (A)"
                  disabled={!anchoManual}
                  value={anchoManual ? parametros.A : (aCompactoTexto ?? "")}
                  onChange={(e) => actualizar("A", e.target.value)}
                />
                <span className="mt-1 flex items-center justify-between gap-2 font-normal text-acero-400">
                  {anchoManual ? "Escrito a mano" : "A = 3 × L, bloque compacto"}
                  <button
                    type="button"
                    className="text-solar-700 hover:underline"
                    onClick={() => cambiarAnchoManual(!anchoManual)}
                  >
                    {anchoManual ? "Usar 3 × L" : "Ingresar a mano"}
                  </button>
                </span>
              </Entrada>
              <Entrada etiqueta="Capacidad deseada (kWp)">
                <input className={CAMPO} inputMode="decimal" aria-label="Capacidad deseada (kWp)" value={parametros.kwp} onChange={(e) => actualizar("kwp", e.target.value)} />
              </Entrada>
              <CamposPasillos
                columnas={parametros.pasilloColumnas}
                dentro={parametros.pasilloDentro}
                inversoresCada={parametros.inversoresCada}
                inversoresAncho={parametros.pasilloInversores}
                onColumnas={(v) => actualizar("pasilloColumnas", v)}
                onDentro={(v) => actualizar("pasilloDentro", v)}
                onInversoresCada={(v) => actualizar("inversoresCada", v)}
                onInversoresAncho={(v) => actualizar("pasilloInversores", v)}
              />
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
              {layout && parametrosCambiados && (
                <span role="status" className="text-xs text-solar-700">
                  Cambiaste los datos: vuelve a generar para ver el resultado.
                </span>
              )}
              <button
                type="submit"
                disabled={!puedeGenerar || generando}
                className="rounded-lg bg-solar-500 px-5 py-2 text-sm font-semibold text-acero-50 transition hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {generando ? "Generando…" : layout ? "Volver a generar" : "Generar layout"}
              </button>
            </div>
          </form>

          {terreno && (
            <PestanasPlano3D
              mapa={
                ubicacion ? (
                  <MapaLayout
                    ubicacion={ubicacion}
                    orientacionNorte={terreno.orientacion_norte}
                    terreno={terreno.vertices}
                    caminos={caminos}
                    bloques={bloquesDibujo}
                    inversores={inversoresLeyenda}
                  />
                ) : undefined
              }
              datos3d={{
                terreno: terreno.vertices,
                caminos: caminos.map((c) => c.vertices),
                bloques: bloquesDibujo,
                anguloMontaje: equipo?.angulo_montaje ?? null,
                orientacionNorte: terreno.orientacion_norte,
              }}
              bloqueadas={edicion ? "Guarda o descarta los cambios de los bloques." : undefined}
              plano={
                <div>
                  {layout && !layout.desactualizado && layout.bloques.length > 0 && (
                    <div className="mb-2 flex flex-wrap items-center justify-end gap-2" aria-label="Mover bloques">
                      {edicion ? (
                        <>
                          <p role="status" className={`mr-auto text-xs ${motivosRojo.length ? "text-red-600" : "text-acero-500"}`}>
                            {motivosRojo.length
                              ? `Los bloques en rojo no se pueden guardar: ${motivosRojo.join(", ")}.`
                              : "Arrastra un bloque o un inversor para moverlo. Para sacar un bloque, elígelo y usa Quitar bloque."}
                          </p>
                          <button
                            type="button"
                            className="rounded-md border border-acero-300 px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100 disabled:opacity-50"
                            disabled={seleccionado === null || edicion.length <= 1 || guardandoBloques}
                            onClick={quitarSeleccionado}
                          >
                            Quitar bloque
                          </button>
                          <button
                            type="button"
                            className="rounded-md border border-acero-300 px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100 disabled:opacity-50"
                            disabled={guardandoBloques}
                            onClick={descartarEdicion}
                          >
                            Descartar
                          </button>
                          <button
                            type="button"
                            className="rounded-md bg-solar-500 px-3 py-1.5 text-sm font-semibold text-acero-50 hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50"
                            disabled={!edicionCambiada || motivosRojo.length > 0 || guardandoBloques}
                            onClick={() => void unaVez("guardar-bloques", guardarEdicion)}
                          >
                            {guardandoBloques ? "Guardando…" : "Guardar bloques"}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="rounded-md border border-solar-500 px-3 py-1.5 text-sm font-semibold text-solar-700 hover:bg-solar-50"
                          onClick={empezarEdicion}
                        >
                          Mover bloques a mano
                        </button>
                      )}
                    </div>
                  )}
                  <VistaLayout
                    terreno={terreno.vertices}
                    caminos={caminos.map((c) => c.vertices)}
                    caminosGuia={caminos.map((c) => c.tipo !== TipoCamino.ACCESO)}
                    bloques={bloquesDibujo}
                    orientacionNorte={terreno.orientacion_norte}
                    desactualizado={layout?.desactualizado}
                    inversores={inversoresLeyenda}
                    separacionColumnas={layout?.parametros.pasillo_inversores_cada ? layout.parametros.pasillo_este_oeste_m : undefined}
                    inversoresConProblema={inversoresConProblema}
                    inversoresFijos={
                      edicion
                        ? Object.entries(inversoresEdicion).map(([k, centro]) => ({ inversor: Number(k), centro }))
                        : (layout?.ubicacion_inversores ?? [])
                    }
                    onIniciarArrastreInversor={(inversor, centro) => {
                      origenInversor.current = inversoresEdicion[inversor] ?? centro;
                    }}
                    onArrastrarInversor={(inversor, [dx, dy]) => {
                      const origen = origenInversor.current;
                      if (!origen) return;
                      setInversoresEdicion((actuales) => ({ ...actuales, [inversor]: [origen[0] + dx, origen[1] + dy] }));
                    }}
                    editable={edicion !== null}
                    seleccionado={seleccionado}
                    onSeleccionar={setSeleccionado}
                    onIniciarArrastre={(clave) => {
                      origenArrastre.current = edicion?.find((b) => b.clave === clave)?.origen ?? null;
                    }}
                    onArrastrar={(clave, [dx, dy]) => {
                      const origen = origenArrastre.current;
                      if (!origen) return;
                      setEdicion((lista) =>
                        lista ? lista.map((b) => (b.clave === clave ? { ...b, origen: [origen[0] + dx, origen[1] + dy] } : b)) : lista,
                      );
                    }}
                  />
                </div>
              }
            />
          )}
        </div>

        {/* Resultados */}
        <aside className="space-y-5 self-start lg:sticky lg:top-6 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pr-1">
          <div className="grid grid-cols-3 gap-3">
            {[
              { etiqueta: "paneles", valor: layout ? numero(layout.total_paneles, 0) : "–", clase: "text-sky-800" },
              { etiqueta: "kWp", valor: layout ? numero(layout.potencia_kwp, 1) : "–", clase: "text-green-800" },
              { etiqueta: "bloques", valor: layout ? numero(layout.bloques.length, 0) : "–", clase: "text-acero-900" },
            ].map((d) => (
              <div key={d.etiqueta} className="rounded-xl border border-acero-200 bg-superficie px-4 py-3">
                <p className={`text-xl font-bold ${d.clase}`}>{d.valor}</p>
                <p className="text-xs text-acero-500">{d.etiqueta}</p>
              </div>
            ))}
          </div>

          {!layout ? (
            <div className="rounded-xl border border-dashed border-acero-300 bg-superficie p-5 text-sm text-acero-500">
              Genera el layout para ver los bloques y la potencia instalada.
            </div>
          ) : (
            <>
              <Tarjeta titulo="Planta">
                <dl className="mt-3 space-y-2">
                  {capacidad && <Fila nombre="Capacidad pedida" valor={`${numero(capacidad.deseada_kwp, 1)} kWp`} />}
                  <Fila nombre="Capacidad instalada" valor={`${numero(layout.potencia_kwp, 1)} kWp`} />
                  {capacidad && !capacidad.cabe && (
                    <Fila nombre="Máximo que entra" valor={`${numero(capacidad.maxima_kwp, 1)} kWp`} />
                  )}
                  <Fila nombre="Área útil" valor={`${numero(layout.area_util_m2, 2)} m²`} />
                  {/* En m² y sin la fórmula debajo (recorrido del 14 de diciembre): el área de los bloques vista desde arriba */}
                  <Fila nombre="Área ocupada" valor={`${formatoCantidad(layout.area_ocupada_m2)} m²`} />
                </dl>
              </Tarjeta>

              <Tarjeta titulo="Bloques">
                <table className="mt-3 w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-acero-400">
                      <th className="pb-2 pr-3 font-medium">Tipo</th>
                      <th className="whitespace-nowrap pb-2 pr-3 font-medium">L × A</th>
                      <th className="pb-2 pr-3 text-right font-medium">Paneles por bloque</th>
                      <th className="pb-2 pr-3 text-right font-medium">Bloques iguales</th>
                      <th className="pb-2 text-right font-medium">Compacto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-acero-100">
                    {layout.tipos.map((t) => (
                      <tr key={t.tipo}>
                        <td className="py-1.5 pr-3">
                          <span
                            className={[
                              "inline-block min-w-6 rounded px-1.5 text-center text-xs font-semibold",
                              t.en_proporcion ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-900",
                            ].join(" ")}
                          >
                            {t.tipo}
                          </span>
                        </td>
                        <td className="whitespace-nowrap py-1.5 pr-3 text-acero-700">
                          {t.paneles_largo} × {t.paneles_ancho}
                        </td>
                        <td className="py-1.5 pr-3 text-right text-acero-700">{numero(t.paneles_largo * t.paneles_ancho, 0)}</td>
                        <td className="py-1.5 pr-3 text-right font-medium text-acero-800">{t.repeticiones}</td>
                        <td className="py-1.5 text-right text-acero-600">{t.en_proporcion ? "Sí" : "No"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Tarjeta>

              {layout.inversores.length > 0 && <TarjetaInversores layout={layout} />}

              {avisosLayout.length > 0 && (
                <ul className="space-y-2">
                  {avisosLayout.map((a) => (
                    <li key={a} className="rounded-lg border border-solar-200 bg-solar-50 px-3 py-2 text-xs text-solar-900">
                      {a}
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </aside>
      </div>

      <BarraPaso
        // Con cambios sin guardar, useCambiosSinGuardar pregunta antes de salir
        atras={{ etiqueta: "← Anterior", onClick: () => void navegar(rutaPaso(proyectoId, 2)) }}
        // Con layout, los paneles, kWp y bloques ya están arriba en el resumen (revisión del 22 de diciembre)
        resumen={layout ? undefined : "Genera el layout para continuar"}
        adelante={{
          etiqueta: "Confirmar layout →",
          deshabilitado: !layout || layout.desactualizado,
          titulo: !layout
            ? "Genera el layout antes de confirmarlo"
            : layout.desactualizado
              ? "Vuelve a generar el layout antes de confirmarlo"
              : undefined,
          onClick: () => void navegar(`/generar/${proyectoId}/confirmacion`),
        }}
      />
    </div>
  );
}
