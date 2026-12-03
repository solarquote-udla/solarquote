/**
 * Asistente, Paso 3: layout (RF-03).
 *
 * El plano con los bloques a la izquierda y, a la derecha, el resumen, la
 * planta, los bloques y los inversores. Se eligen L, A, los dos pasillos,
 * la capacidad y la orientación; el backend distribuye los bloques y
 * devuelve todo calculado: esta pantalla no recalcula ninguna cifra.
 *
 * Simplificado en la revisión del 2 de diciembre: salieron los caminos,
 * la edición a mano de bloques y el detalle eléctrico (strings, MPPT,
 * colores y reparto por inversor). Las separaciones de 6 y 2 cm y la
 * tolerancia del bloque compacto ya no se escriben: las pone el backend.
 * Los inversores quedan como una tarjeta con la relación DC/AC calculada
 * con los paneles que entraron en el layout.
 */

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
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
import { generarLayout, obtenerLayout } from "@/services/layout";
import { obtenerProyecto } from "@/services/proyectos";
import { obtenerTerreno } from "@/services/terreno";
import {
  TipoCamino,
  type ConfiguracionEquipo,
  type Layout,
  type LayoutGenerar,
  type Orientacion,
  type Proyecto,
  type Terreno,
} from "@/types/api";
import { aCompacto, esCompacto } from "@/utils/bloque";
import { formatearArea } from "@/utils/geometria";
import { textoRelacionDcAc } from "@/utils/inversores";

const CAMPO =
  "w-full rounded-lg border border-acero-300 px-3 py-2 text-sm focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500";

// Mismos valores por defecto que el backend (schemas/layout.py). A vacío =
// bloque compacto (A = 3 × L).
const PARAMETROS_DEFECTO = {
  L: "4",
  A: "",
  // Pasillo entre columnas de bloques (separación este-oeste) y entre
  // bloques de una misma columna (norte-sur), en metros.
  pasilloColumnas: "2",
  pasilloDentro: "2",
  kwp: "",
  aMinimo: "1",
  // Norte (filas de norte a sur) o alineados con el terreno
  orientacion: "norte" as Orientacion,
};
type Parametros = typeof PARAMETROS_DEFECTO;

/** Igual que PANELES_LARGO_MAXIMO y PANELES_ANCHO_MAXIMO del backend. */
const L_MAXIMO = 40;
const A_MAXIMO = 500;
/** Igual que el límite de los pasillos en schemas/layout.py. */
const PASILLO_MAXIMO = 20;
/**
 * Qué tan cerca de 3 × L cuenta como compacto, igual que TOLERANCIA_DEFECTO
 * del backend (10 × 28 es compacto). No se muestra: la pantalla solo dice
 * si el bloque es compacto o no (Santi, 2 de diciembre).
 */
const TOLERANCIA_COMPACTO = 0.2;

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
    kwp: usarObjetivo
      ? objetivo
      : l.parametros.capacidad_deseada_kwp == null
        ? ""
        : String(l.parametros.capacidad_deseada_kwp),
    aMinimo: String(l.parametros.paneles_ancho_minimo ?? 1),
    orientacion: l.parametros.orientacion_bloques ?? "norte",
  };
}

/** Número desde texto, aceptando coma decimal. Vacío → null. */
function aNumero(valor: string): number | null {
  const limpio = valor.trim().replace(",", ".");
  if (limpio === "") return null;
  const n = Number(limpio);
  return Number.isFinite(n) ? n : Number.NaN;
}

/** La tolerancia y las separaciones no se envían: el backend usa las de HEXtructure. */
function aPeticion(p: Parametros): { datos: LayoutGenerar } | { error: string } {
  const largo = aNumero(p.L);
  const ancho = aNumero(p.A);
  const pasilloColumnas = aNumero(p.pasilloColumnas);
  const pasilloDentro = aNumero(p.pasilloDentro);
  const kwp = aNumero(p.kwp);
  const aMinimo = aNumero(p.aMinimo);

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
  if (kwp !== null && Number.isNaN(kwp)) return { error: "Revisa la capacidad deseada: debe ser un número en kWp." };
  if (aMinimo === null || !Number.isInteger(aMinimo) || aMinimo < 1)
    return { error: "Revisa el A mínimo: debe ser un número entero desde 1." };
  if (aMinimo > (ancho ?? aCompacto(largo)))
    return { error: `Revisa el A mínimo: no puede ser mayor que A (${ancho ?? aCompacto(largo)}).` };

  return {
    datos: {
      paneles_largo: largo,
      paneles_ancho: ancho,
      pasillo_este_oeste_m: pasilloColumnas as number,
      pasillo_norte_sur_m: pasilloDentro as number,
      capacidad_deseada_kwp: kwp,
      paneles_ancho_minimo: aMinimo,
      orientacion_bloques: p.orientacion,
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
 * strings ni reparto por bloque (revisión del 2 de diciembre).
 */
function TarjetaInversores({ layout, proyectoId }: { layout: Layout; proyectoId: number }) {
  // Inversores iguales en una sola línea: "2 × Huawei SUN2000 de 160 kW"
  const grupos = new Map<string, { texto: string; cantidad: number }>();
  for (const inv of layout.inversores) {
    const texto = `${inv.marca} ${inv.modelo} de ${numero(inv.potencia_kw, 1)} kW`;
    const grupo = grupos.get(texto);
    if (grupo) grupo.cantidad += 1;
    else grupos.set(texto, { texto, cantidad: 1 });
  }
  const analisis = layout.analisis_inversores;
  const faltanEntradas = analisis && analisis.paneles_admitidos !== null && analisis.paneles > analisis.paneles_admitidos;
  const ajustar = analisis && (analisis.estado === "recorte" || faltanEntradas) && analisis.sugeridos > layout.inversores.length;

  return (
    <Tarjeta titulo="Inversores">
      <ul className="mt-3 space-y-1 text-sm text-acero-800">
        {[...grupos.values()].map((g) => (
          <li key={g.texto}>
            {g.cantidad} × {g.texto}
          </li>
        ))}
      </ul>
      {analisis && (
        <div aria-label="Relación DC/AC del layout" className="mt-3 space-y-1 border-t border-acero-200 pt-3 text-xs text-acero-600">
          <p className="text-sm font-medium text-acero-800">
            Relación DC/AC = {numero(analisis.potencia_dc_kwp, 1)} kWp ÷ {numero(analisis.potencia_ac_kw, 1)} kW ={" "}
            {numero(analisis.relacion_dc_ac, 2)}
          </p>
          <p>Con los {numero(analisis.paneles, 0)} paneles que entraron en el layout.</p>
          <p>{textoRelacionDcAc(analisis.estado, analisis.relacion_maxima)}</p>
          {faltanEntradas && (
            <p>
              Faltan entradas: los inversores admiten {numero(analisis.paneles_admitidos ?? 0, 0)} paneles y hay{" "}
              {numero(analisis.paneles, 0)}.
            </p>
          )}
          {ajustar && (
            <p className="text-amber-800">
              Se sugieren {analisis.sugeridos} inversores del modelo del inversor 1.{" "}
              <Link to={rutaPaso(proyectoId, 2)} className="font-semibold underline">
                Ajustar en el Paso 2
              </Link>
            </p>
          )}
        </div>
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
  alNorte,
  onColumnas,
  onDentro,
}: {
  columnas: string;
  dentro: string;
  alNorte: boolean;
  onColumnas: (valor: string) => void;
  onDentro: (valor: string) => void;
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
          {alNorte && (
            <text x="40" y="6" textAnchor="middle" className="fill-acero-500 text-[7px] font-bold">
              N
            </text>
          )}
        </svg>
        <div className="grid flex-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs font-medium text-acero-600">
            Pasillo entre columnas (m)
            <input className={`mt-1 ${CAMPO}`} inputMode="decimal" aria-label="Pasillo entre columnas (m)" value={columnas} onChange={(e) => onColumnas(e.target.value)} />
            <span className="mt-1 flex items-center gap-1.5 font-normal text-acero-400">
              <span className="inline-block h-2 w-3 rounded-sm bg-amber-500" aria-hidden="true" />
              {alNorte ? "Este-oeste: de una columna de bloques a la siguiente" : "De una columna de bloques a la siguiente"}
            </span>
          </label>
          <label className="block text-xs font-medium text-acero-600">
            Pasillo dentro de la columna (m)
            <input className={`mt-1 ${CAMPO}`} inputMode="decimal" aria-label="Pasillo dentro de la columna (m)" value={dentro} onChange={(e) => onDentro(e.target.value)} />
            <span className="mt-1 flex items-center gap-1.5 font-normal text-acero-400">
              <span className="inline-block h-2 w-3 rounded-sm bg-sky-500" aria-hidden="true" />
              {alNorte ? "Norte-sur: entre bloques de la misma columna" : "Entre bloques de la misma columna"}
            </span>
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
  const [generando, setGenerando] = useState(false);
  // "Editar datos" del encabezado tiene su propio formulario
  const [encabezadoSucio, setEncabezadoSucio] = useState(false);
  const avisos = useAvisos();
  const setError = avisos.error;
  const unaVez = useAccionUnica();
  const navegar = useNavigate();

  // ─── Bloque compacto (Santi, 17 de noviembre y 2 de diciembre) ──
  // HEXtructure recomienda A = 3 × L, pero el cliente puede pedir otro A:
  // el sistema solo dice si el bloque es compacto o no. Nunca bloquea.
  const largoEscrito = aNumero(parametros.L);
  const largoValido =
    largoEscrito !== null && Number.isInteger(largoEscrito) && largoEscrito >= 2 && largoEscrito % 2 === 0
      ? largoEscrito
      : null;
  const aCompactoTexto = largoValido ? String(aCompacto(largoValido)) : null;
  const indicadorBloque = useMemo(() => {
    if (!largoValido) return null;
    const anchoEscrito = aNumero(parametros.A);
    const ancho = anchoEscrito === null ? aCompacto(largoValido) : anchoEscrito;
    if (!Number.isInteger(ancho) || ancho < 1) return null;
    const ideal = aCompacto(largoValido);
    return esCompacto(largoValido, ancho, TOLERANCIA_COMPACTO)
      ? {
          compacto: true,
          texto:
            ancho === ideal
              ? `Bloque ${largoValido} × ${ancho}: compacto, A = 3 × L.`
              : `Bloque ${largoValido} × ${ancho}: compacto, cerca de A = 3 × L = ${ideal}.`,
        }
      : {
          compacto: false,
          texto: `Bloque ${largoValido} × ${ancho}: no compacto. HEXtructure recomienda A = 3 × L = ${ideal} por resistencia a sismos. Si el cliente lo pide así, se puede cotizar igual.`,
        };
  }, [largoValido, parametros.A]);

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
      setParametros(desdeLayout(nuevo, equipo?.potencia_objetivo_kwp ?? null));
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo generar el layout"));
    } finally {
      setGenerando(false);
    }
  }

  // ─── Render ──────────────────────────────────────────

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
  useCambiosSinGuardar(parametrosCambiados || encabezadoSucio);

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
        <Link to="/historial" className="mt-4 inline-block text-sm text-solar-700 hover:underline">
          Volver al historial
        </Link>
      </div>
    );
  }

  const faltaTerreno = terreno === null;
  const faltaEquipo = equipo === null;
  const puedeGenerar = !faltaTerreno && !faltaEquipo;
  // Los caminos ya no se agregan; solo se dibujan los de proyectos anteriores
  const caminos = terreno?.caminos ?? [];
  const bloquesDibujo = (layout?.bloques ?? []).map((b, i) => ({ ...b, clave: i }));
  // El bloque escrito, mientras no se genere con él (después lo dicen los avisos)
  const mostrarIndicador = indicadorBloque && (!layout || parametrosCambiados);
  const capacidad = layout?.capacidad ?? null;

  return (
    <div className="mx-auto max-w-7xl">
      <EncabezadoProyecto
        paso={3}
        proyecto={proyecto}
        onCambiosSinGuardar={setEncabezadoSucio}
        onActualizado={async (p) => {
          setProyecto(p);
          // La latitud entra en la huella del layout: puede quedar desactualizado
          setLayout(await obtenerLayout(proyectoId));
        }}
      />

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
        {/* ─── Parámetros y plano ───────────────────────── */}
        <div className="space-y-5 lg:col-span-2">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void unaVez("generar", () => generar(e));
            }}
            className="rounded-xl border border-acero-200 bg-superficie p-5"
          >
            <div className="grid gap-4 sm:grid-cols-3">
              <Entrada
                etiqueta="Paneles en el largo (L)"
                ayuda="Uno detrás de otro, en la inclinación. Siempre par: la estructura empieza y termina en un soporte en V."
              >
                <input className={CAMPO} inputMode="numeric" aria-label="Paneles en el largo (L)" value={parametros.L} onChange={(e) => actualizar("L", e.target.value)} />
              </Entrada>
              <Entrada
                etiqueta="Paneles en el ancho (A)"
                ayuda={`Uno al lado del otro. Si lo dejas vacío se usa 3 × L${aCompactoTexto ? ` = ${aCompactoTexto}` : ""}, el bloque compacto.`}
              >
                <input className={CAMPO} inputMode="numeric" aria-label="Paneles en el ancho (A)" placeholder={aCompactoTexto ?? "3 × L"} value={parametros.A} onChange={(e) => actualizar("A", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="Capacidad deseada (kWp)" ayuda="Si lo dejas vacío, se ponen todos los paneles que entran.">
                <input className={CAMPO} inputMode="decimal" aria-label="Capacidad deseada (kWp)" placeholder="Todos los que entran" value={parametros.kwp} onChange={(e) => actualizar("kwp", e.target.value)} />
              </Entrada>
              <Entrada
                etiqueta="A mínimo"
                ayuda="El bloque más angosto que se acepta, en paneles de A. Con 1 se usa todo el espacio; más alto evita bloques muy angostos al final de una columna."
              >
                <input className={CAMPO} inputMode="numeric" aria-label="A mínimo" value={parametros.aMinimo} onChange={(e) => actualizar("aMinimo", e.target.value)} />
              </Entrada>
              <div className="sm:col-span-2">
                <Entrada
                  etiqueta="Orientación de los bloques"
                  ayuda="Alineado al terreno: gira los bloques para seguir el lado del terreno donde entran más paneles."
                >
                  <select
                    className={CAMPO}
                    aria-label="Orientación de los bloques"
                    value={parametros.orientacion}
                    onChange={(e) => actualizar("orientacion", e.target.value as Orientacion)}
                  >
                    <option value="norte">Norte (filas de norte a sur)</option>
                    <option value="terreno">Alineado al terreno</option>
                  </select>
                </Entrada>
                {/* Solo cuando importa: sin capacidad pedida o si no se alcanzó (revisión del 30 de noviembre) */}
                {layout?.paneles_por_orientacion && !layout.desactualizado && (!capacidad || !capacidad.cabe) && (
                  <p role="status" className="mt-1 text-xs text-acero-500">
                    Con este terreno entran como máximo {numero(layout.paneles_por_orientacion.norte, 0)} paneles siguiendo el norte y{" "}
                    {numero(layout.paneles_por_orientacion.terreno, 0)} alineados al terreno.
                  </p>
                )}
              </div>
              <CamposPasillos
                columnas={parametros.pasilloColumnas}
                dentro={parametros.pasilloDentro}
                alNorte={parametros.orientacion === "norte"}
                onColumnas={(v) => actualizar("pasilloColumnas", v)}
                onDentro={(v) => actualizar("pasilloDentro", v)}
              />
            </div>
            {mostrarIndicador && (
              <p
                role="status"
                className={[
                  "mt-3 rounded-lg px-3 py-2 text-sm",
                  indicadorBloque.compacto ? "bg-green-50 text-green-800" : "bg-amber-50 text-amber-900",
                ].join(" ")}
              >
                {indicadorBloque.texto}
              </p>
            )}
            <div className="mt-4 flex justify-end">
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
              plano={
                <VistaLayout
                  terreno={terreno.vertices}
                  caminos={caminos.map((c) => c.vertices)}
                  caminosGuia={caminos.map((c) => c.tipo !== TipoCamino.ACCESO)}
                  bloques={bloquesDibujo}
                  orientacionNorte={terreno.orientacion_norte}
                  desactualizado={layout?.desactualizado}
                />
              }
            />
          )}
        </div>

        {/* ─── Resultados ───────────────────────────────── */}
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
                  <Fila nombre="Área útil" valor={formatearArea(layout.area_util_m2)} />
                  <Fila
                    nombre="Ocupación"
                    valor={`${numero((100 * layout.area_ocupada_m2) / layout.area_util_m2, 1)} %`}
                  />
                </dl>
                <p className="mt-2 text-xs text-acero-400">Ocupación = área de los bloques ÷ área útil del terreno.</p>
              </Tarjeta>

              <Tarjeta titulo="Bloques">
                <table className="mt-3 w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-acero-400">
                      <th className="pb-2 font-medium">Tipo</th>
                      <th className="pb-2 font-medium">L × A</th>
                      <th className="pb-2 text-right font-medium">Bloques iguales</th>
                      <th className="pb-2 text-right font-medium">Compacto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-acero-100">
                    {layout.tipos.map((t) => (
                      <tr key={t.tipo}>
                        <td className="py-1.5">
                          <span
                            className={[
                              "inline-block min-w-6 rounded px-1.5 text-center text-xs font-semibold",
                              t.en_proporcion ? "bg-sky-100 text-sky-800" : "bg-amber-100 text-amber-900",
                            ].join(" ")}
                          >
                            {t.tipo}
                          </span>
                        </td>
                        <td className="py-1.5 text-acero-700">
                          {t.paneles_largo} × {t.paneles_ancho}
                        </td>
                        <td className="py-1.5 text-right font-medium text-acero-800">{t.repeticiones}</td>
                        <td className="py-1.5 text-right text-acero-600">{t.en_proporcion ? "Sí" : "No"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <dl className="mt-4 space-y-2 border-t border-acero-200 pt-3">
                  <Fila
                    nombre="Bloque completo"
                    valor={`${layout.parametros.paneles_largo} × ${layout.paneles_ancho_ideal} = ${numero(layout.parametros.paneles_largo * layout.paneles_ancho_ideal, 0)} paneles`}
                  />
                  <Fila nombre="Medidas del bloque" valor={`${numero(layout.largo_bloque_m)} × ${numero(layout.ancho_bloque_m)} m`} />
                  <Fila nombre="Pasillo entre columnas" valor={`${numero(layout.separacion_este_oeste_m)} m`} />
                  <Fila nombre="Pasillo dentro de la columna" valor={`${numero(layout.separacion_norte_sur_m)} m`} />
                </dl>
                <p className="mt-2 text-xs text-acero-400">
                  Las medidas incluyen {numero((layout.parametros.separacion_paneles_largo_m ?? 0) * 100, 1)} cm entre filas y{" "}
                  {numero((layout.parametros.separacion_paneles_ancho_m ?? 0) * 100, 1)} cm entre paneles, propios de la estructura.
                </p>
              </Tarjeta>

              {layout.inversores.length > 0 && <TarjetaInversores layout={layout} proyectoId={proyecto.id} />}

              {layout.advertencias.length > 0 && (
                <ul className="space-y-2">
                  {layout.advertencias.map((a) => (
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
        resumen={
          layout
            ? `${numero(layout.total_paneles, 0)} paneles · ${numero(layout.potencia_kwp, 1)} kWp · ${layout.bloques.length} bloques`
            : "Genera el layout para continuar"
        }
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
