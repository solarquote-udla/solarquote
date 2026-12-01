/**
 * Asistente, Paso 3 — Caminos + Layout (RF-01 caminos, RF-03 layout).
 *
 * Como en el prototipo: el plano con los bloques a la izquierda y, a la
 * derecha, el resumen, los caminos de acceso y las advertencias de la
 * proporción antisísmica. Agregar o quitar un camino deja el layout
 * desactualizado hasta volver a generarlo.
 *
 * El usuario elige L, los dos pasillos, la tolerancia de proporción y,
 * opcionalmente, una capacidad en kWp. El backend distribuye los bloques
 * y devuelve todo calculado; esta pantalla solo lo muestra. Igual que en
 * terreno y equipo, ninguna cifra se recalcula en el navegador.
 *
 * Edición manual (SQ-64): los bloques se pueden mover, acortar, alargar y
 * eliminar sobre el plano. Se trabaja sobre un borrador local que se
 * valida en vivo con las mismas reglas del backend; al guardar, el
 * backend recalcula tipos, potencia y eléctrica.
 *
 * Inversores: cada bloque se pinta con el color del inversor al que va
 * conectado. El backend los reparte al generar; "Reagrupar" los vuelve a
 * repartir y, en modo edición, un bloque se puede pasar a otro inversor.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { AvisoNoCompacto } from "@/components/AvisoNoCompacto";
import { BarraPaso } from "@/components/BarraPaso";
import { EncabezadoProyecto } from "@/components/EncabezadoProyecto";
import { rutaPaso } from "@/components/asistente";
import { MapaLayout } from "@/components/MapaLayout";
import { PestanasPlano3D, type VistaLayout as VistaDelLayout } from "@/components/PestanasPlano3D";
import { VistaLayout, type BloqueDibujo } from "@/components/VistaLayout";
import { useCambiosSinGuardar } from "@/hooks/useCambiosSinGuardar";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAvisos } from "@/hooks/useAvisos";
import { mensajeDeError } from "@/services/api";
import { obtenerEquipo } from "@/services/equipo";
import { generarLayout, guardarBloques, obtenerLayout, reagruparLayout } from "@/services/layout";
import { obtenerProyecto } from "@/services/proyectos";
import { agregarCamino, eliminarCamino, obtenerTerreno } from "@/services/terreno";
import {
  AYUDA_TIPO_CAMINO,
  ETIQUETAS_TIPO_CAMINO,
  TipoCamino,
  type ConfiguracionEquipo,
  type Layout,
  type LayoutGenerar,
  type Orientacion,
  type Proyecto,
  type Punto,
  type Terreno,
} from "@/types/api";
import {
  redondearMm,
  validarBloques,
  verticesBloque,
  type BloqueEdicion,
  type GeometriaLayout,
} from "@/utils/edicionLayout";
import { aCompacto, esCompacto } from "@/utils/bloque";
import { corredor, esPoligonoSimple, largoEje, medidasCamino, nombreCaminoDibujado } from "@/utils/caminos";
import { formatearArea, limitesDe } from "@/utils/geometria";
import { ajustarAngulo } from "@/utils/terrenoMapa";
import { colorInversor } from "@/utils/inversores";

/** Un bloque del borrador: geometría editable más el inversor al que va. */
type BloqueBorrador = BloqueEdicion & { inversor: number };

/** El arrastre se ajusta al centímetro: más fino no se puede replantear en obra. */
const AJUSTE_ARRASTRE_M = 0.01;

/** Movimiento mínimo para que un arrastre cuente: por debajo es un clic. */
const ZONA_MUERTA_M = 0.05;

/** Desplazamiento con las flechas del teclado; con Shift, 1 m. */
const PASO_TECLADO_M = 0.1;

const ajustar = (v: number) => Math.round(v / AJUSTE_ARRASTRE_M) * AJUSTE_ARRASTRE_M;

/** Misma identidad que usa el backend para contar ediciones. */
const claveIdentidad = (origen: Punto, a: number) =>
  `${origen[0].toFixed(2)}|${origen[1].toFixed(2)}|${a}`;

function contarCambios(original: BloqueEdicion[], borrador: BloqueEdicion[]): number {
  const previos = new Set(original.map((b) => claveIdentidad(b.origen, b.paneles_ancho)));
  const nuevos = new Set(borrador.map((b) => claveIdentidad(b.origen, b.paneles_ancho)));
  const agregados = [...nuevos].filter((k) => !previos.has(k)).length;
  const quitados = [...previos].filter((k) => !nuevos.has(k)).length;
  return Math.max(agregados, quitados);
}

/** Bloques que cambiaron de inversor (los movidos se comparan por su clave local). */
function contarCambiosDeInversor(original: BloqueBorrador[], borrador: BloqueBorrador[]): number {
  const antes = new Map(original.map((b) => [b.clave, b.inversor]));
  return borrador.filter((b) => antes.has(b.clave) && antes.get(b.clave) !== b.inversor).length;
}

/**
 * Letra de tipo para el borrador, con la misma regla que el backend:
 * el A más repetido es "A", luego el siguiente…
 */
function letrasPorA(bloques: BloqueEdicion[]): Map<number, string> {
  const conteo = new Map<number, number>();
  for (const b of bloques) conteo.set(b.paneles_ancho, (conteo.get(b.paneles_ancho) ?? 0) + 1);
  const orden = [...conteo.entries()].sort((x, y) => y[1] - x[1] || y[0] - x[0]);
  return new Map(orden.map(([a], i) => [a, i < 26 ? String.fromCharCode(65 + i) : `T${i + 1}`]));
}

const CAMPO =
  "w-full rounded-lg border border-acero-300 px-3 py-2 text-sm focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500";

// Mismos valores por defecto que el backend (schemas/layout.py). A vacío =
// bloque compacto (A = 3 × L). Las separaciones van en centímetros en la
// pantalla y en metros en la API.
const PARAMETROS_DEFECTO = {
  L: "4",
  A: "",
  // Pasillo entre columnas de bloques (separación este-oeste) y entre
  // bloques de una misma columna (norte-sur), en metros.
  pasilloColumnas: "2",
  pasilloDentro: "2",
  tolerancia: "20",
  kwp: "",
  aMinimo: "1",
  sepLargo: "6",
  sepAncho: "2",
  // Norte (filas de norte a sur) o alineados con el terreno
  orientacion: "norte" as Orientacion,
};
type Parametros = typeof PARAMETROS_DEFECTO;

/** Igual que PANELES_LARGO_MAXIMO y PANELES_ANCHO_MAXIMO del backend. */
const L_MAXIMO = 40;
const A_MAXIMO = 500;
/** Igual que el límite de los pasillos en schemas/layout.py. */
const PASILLO_MAXIMO = 20;


type Direccion = "horizontal" | "vertical";

/** Camino que se está dibujando sobre el mapa: su eje y su ancho. */
interface CaminoEnDibujo {
  eje: Punto[];
  ancho: string;
  tipo: TipoCamino;
  angulosRectos: boolean;
}

interface FormularioCamino {
  direccion: Direccion;
  /** Eje del camino desde el borde inferior (horizontal) o izquierdo (vertical), en m */
  posicion: string;
  ancho: string;
  tipo: TipoCamino;
}

/**
 * Camino recto de borde a borde del terreno, como en el prototipo
 * ("Camino H1 · Horizontal · 4 m de ancho"). El backend lo recorta contra
 * el terreno al calcular el área útil, así que en un terreno irregular
 * puede sobresalir sin problema.
 */
function rectanguloCamino(terreno: Punto[], f: { direccion: Direccion; posicion: number; ancho: number }): Punto[] {
  const caja = limitesDe(terreno);
  // Sin terreno no hay camino que trazar (guardarCamino ya lo impide antes)
  if (!caja) return [];
  const { minX, maxX, minY, maxY } = caja;
  const medio = f.ancho / 2;
  if (f.direccion === "horizontal") {
    const y = minY + f.posicion;
    return [[minX, y - medio], [maxX, y - medio], [maxX, y + medio], [minX, y + medio]];
  }
  const x = minX + f.posicion;
  return [[x - medio, minY], [x + medio, minY], [x + medio, maxY], [x - medio, maxY]];
}

/** Siguiente nombre libre: "Camino H1", "Camino H2"… */
function nombreCamino(existentes: (string | null)[], direccion: Direccion): string {
  const letra = direccion === "horizontal" ? "H" : "V";
  const usados = existentes.flatMap((n) => {
    const m = n?.match(new RegExp(`^Camino ${letra}(\\d+)$`));
    return m ? [Number(m[1])] : [];
  });
  return `Camino ${letra}${Math.max(0, ...usados) + 1}`;
}

/**
 * Sentido y ancho de un camino, para la lista del panel.
 *
 * Para los caminos rectos de borde a borde, el sentido sale del nombre que
 * les da esta pantalla ("Camino H1" o "Camino V1"): adivinarlo por la
 * forma falla en terrenos angostos. Los demás (dibujados en el mapa, en
 * diagonal o con quiebres) muestran su ancho y largo reales.
 */
function describirCamino(nombre: string | null, vertices: Punto[]): string {
  const caja = limitesDe(vertices);
  if (!caja) return "Sin geometría";
  const letra = nombre?.match(/^Camino ([HV])\d+$/)?.[1];
  if (letra) {
    const horizontal = letra === "H";
    return `${horizontal ? "Horizontal" : "Vertical"} · ${numero(horizontal ? caja.maxY - caja.minY : caja.maxX - caja.minX)} m de ancho`;
  }
  // Dibujado en el mapa (o creado antes del asistente): puede ir en diagonal
  // o con quiebres, así que la caja que lo encierra no dice su ancho
  const medidas = medidasCamino(vertices);
  if (!medidas) return "Sin geometría";
  return `${numero(medidas.ancho)} m de ancho · ${numero(medidas.largo, 0)} m de largo`;
}

/** Cuánto mide el terreno en la dirección en que se mide la posición del eje. */
function extensionEje(terreno: Punto[], direccion: Direccion): number {
  const caja = limitesDe(terreno);
  if (!caja) return 0;
  return direccion === "horizontal" ? caja.maxY - caja.minY : caja.maxX - caja.minX;
}

/** Eje centrado del terreno en la dirección del camino, en metros desde el borde. */
function posicionCentrada(terreno: Punto[], direccion: Direccion): string {
  return String(Math.round(extensionEje(terreno, direccion) / 2));
}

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
    tolerancia: String(Math.round(l.parametros.tolerancia_proporcion * 100)),
    kwp: usarObjetivo
      ? objetivo
      : l.parametros.capacidad_deseada_kwp == null
        ? ""
        : String(l.parametros.capacidad_deseada_kwp),
    aMinimo: String(l.parametros.paneles_ancho_minimo ?? 1),
    sepLargo: String(Math.round((l.parametros.separacion_paneles_largo_m ?? 0) * 1000) / 10),
    sepAncho: String(Math.round((l.parametros.separacion_paneles_ancho_m ?? 0) * 1000) / 10),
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

function aPeticion(p: Parametros): { datos: LayoutGenerar } | { error: string } {
  const largo = aNumero(p.L);
  const ancho = aNumero(p.A);
  const pasilloColumnas = aNumero(p.pasilloColumnas);
  const pasilloDentro = aNumero(p.pasilloDentro);
  const tolerancia = aNumero(p.tolerancia);
  const kwp = aNumero(p.kwp);
  const aMinimo = aNumero(p.aMinimo);
  const sepLargo = aNumero(p.sepLargo);
  const sepAncho = aNumero(p.sepAncho);

  if (largo === null || !Number.isInteger(largo) || largo < 2 || largo > L_MAXIMO || largo % 2)
    return { error: `Revisa L: debe ser un número par entre 2 y ${L_MAXIMO}.` };
  if (ancho !== null && (!Number.isInteger(ancho) || ancho < 1 || ancho > A_MAXIMO))
    return { error: `Revisa A: debe ser un número entero entre 1 y ${A_MAXIMO}, o dejarse vacío para el bloque compacto.` };
  for (const [valor, nombre] of [
    [sepLargo, "la separación a lo largo"],
    [sepAncho, "la separación entre paneles"],
  ] as const) {
    if (valor === null || Number.isNaN(valor) || valor < 0 || valor > 50)
      return { error: `Revisa ${nombre}: debe ser un número entre 0 y 50 cm.` };
  }
  for (const [valor, nombre] of [
    [pasilloColumnas, "el pasillo entre columnas"],
    [pasilloDentro, "el pasillo dentro de la columna"],
  ] as const) {
    if (valor === null || Number.isNaN(valor) || valor < 0 || valor > PASILLO_MAXIMO)
      return { error: `Revisa ${nombre}: debe ser un número entre 0 y ${PASILLO_MAXIMO} m.` };
  }
  if (tolerancia === null || Number.isNaN(tolerancia)) return { error: "Revisa la tolerancia: debe ser un porcentaje." };
  if (kwp !== null && Number.isNaN(kwp)) return { error: "Revisa la capacidad deseada: debe ser un número en kWp." };
  if (aMinimo === null || !Number.isInteger(aMinimo) || aMinimo < 1)
    return { error: "Revisa el A mínimo: debe ser un número entero desde 1." };
  if (aMinimo > (ancho ?? aCompacto(largo)))
    return { error: `Revisa el A mínimo: no puede ser mayor que A (${ancho ?? aCompacto(largo)}).` };

  return {
    datos: {
      paneles_largo: largo,
      paneles_ancho: ancho,
      separacion_paneles_largo_m: (sepLargo as number) / 100,
      separacion_paneles_ancho_m: (sepAncho as number) / 100,
      pasillo_este_oeste_m: pasilloColumnas as number,
      pasillo_norte_sur_m: pasilloDentro as number,
      tolerancia_proporcion: tolerancia / 100,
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
    <fieldset className="rounded-lg border border-acero-200 p-3 sm:col-span-3 xl:col-span-2">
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
        <div className="grid flex-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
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

  // ─── Bloque compacto (revisión con HEXtructure, 17 nov 2026) ──
  // L y A los elige el Gerente; el sistema solo avisa si el bloque no es
  // compacto (A = 3 × L). Nunca bloquea.
  const largoEscrito = aNumero(parametros.L);
  const largoValido =
    largoEscrito !== null && Number.isInteger(largoEscrito) && largoEscrito >= 2 && largoEscrito % 2 === 0
      ? largoEscrito
      : null;
  const aCompactoTexto = largoValido ? String(aCompacto(largoValido)) : "3 × L";
  const indicadorBloque = useMemo(() => {
    if (!largoValido) return null;
    const anchoEscrito = aNumero(parametros.A);
    const ancho = anchoEscrito === null ? aCompacto(largoValido) : anchoEscrito;
    if (!Number.isInteger(ancho) || ancho < 1) return null;
    const tolerancia = (aNumero(parametros.tolerancia) ?? 20) / 100;
    return esCompacto(largoValido, ancho, tolerancia)
      ? { compacto: true, texto: `Bloque ${largoValido} × ${ancho}: compacto (antisísmico), cumple A = 3 × L.` }
      : {
          compacto: false,
          texto: `Bloque ${largoValido} × ${ancho}: no es compacto. Para un bloque antisísmico se recomienda A = 3 × L = ${aCompacto(largoValido)}. Se genera igual si el cliente lo pide así.`,
        };
  }, [largoValido, parametros.A, parametros.tolerancia]);
  const [generando, setGenerando] = useState(false);
  const avisos = useAvisos();
  const setError = avisos.error;
  const setAviso = avisos.exito;
  const [confirmarRegenerar, setConfirmarRegenerar] = useState(false);

  // ─── Edición manual (SQ-64) ──────────────────────────
  // null = no se está editando
  const [borrador, setBorrador] = useState<BloqueBorrador[] | null>(null);
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [reagrupando, setReagrupando] = useState(false);
  const origenAlArrastrar = useRef<Punto | null>(null);
  const navegar = useNavigate();
  // "Editar layout" del diagrama de confirmación abre directo la edición
  const navegacion = useLocation();
  const editarAlCargar = useRef((navegacion.state as { editar?: boolean } | null)?.editar === true);

  const [formCamino, setFormCamino] = useState<FormularioCamino | null>(null);
  // Valores con que se abrió el formulario de camino: tocarlo cuenta como cambio
  const [formCaminoInicial, setFormCaminoInicial] = useState<FormularioCamino | null>(null);
  // "Editar datos" del encabezado tiene su propio formulario
  const [encabezadoSucio, setEncabezadoSucio] = useState(false);
  const [procesandoCamino, setProcesandoCamino] = useState(false);
  // Camino dibujado sobre el mapa (revisión de UX del 21 de noviembre)
  const [caminoMapa, setCaminoMapa] = useState<CaminoEnDibujo | null>(null);
  // Pestaña del layout; null = la que corresponde (Mapa si hay ubicación)
  const [vistaElegida, setVistaElegida] = useState<VistaDelLayout | null>(null);
  const unaVez = useAccionUnica();

  const original = useMemo<BloqueBorrador[]>(
    () =>
      (layout?.bloques ?? []).map((b, i) => ({
        clave: i,
        origen: b.vertices[3],
        paneles_ancho: b.paneles_ancho,
        inversor: b.inversor,
      })),
    [layout],
  );

  const geometria = useMemo<GeometriaLayout | null>(
    () =>
      layout
        ? {
            largo_m: layout.largo_bloque_m,
            lado_menor_m: layout.lado_menor_m,
            separacion_ancho_m: layout.separacion_paneles_ancho_m ?? 0,
            angulo_norte: layout.angulo_norte,
          }
        : null,
    [layout],
  );

  const problemas = useMemo(
    () =>
      borrador && geometria && terreno
        ? validarBloques(borrador, geometria, terreno.vertices, terreno.caminos.map((c) => c.vertices))
        : new Map<number, string>(),
    [borrador, geometria, terreno],
  );

  const cambios = useMemo(
    () => (borrador ? contarCambios(original, borrador) + contarCambiosDeInversor(original, borrador) : 0),
    [borrador, original],
  );

  /** Inversores del equipo: los del layout se calculan con el equipo actual, son los mismos. */
  const cantidadInversores = layout?.inversores.length || equipo?.inversores.length || 1;

  /** Bloques a dibujar: los guardados, o el borrador si se está editando. */
  const dibujo = useMemo<BloqueDibujo[]>(() => {
    if (!layout) return [];
    if (!borrador || !geometria) {
      return layout.bloques.map((b, i) => ({ ...b, clave: i }));
    }
    const tolerancia = layout.parametros.tolerancia_proporcion;
    const letras = letrasPorA(borrador);
    return borrador.map((b) => ({
      clave: b.clave,
      vertices: verticesBloque(b, geometria),
      tipo: letras.get(b.paneles_ancho) ?? "?",
      paneles_largo: layout.parametros.paneles_largo,
      paneles_ancho: b.paneles_ancho,
      en_proporcion: esCompacto(layout.parametros.paneles_largo, b.paneles_ancho, tolerancia),
      inversor: b.inversor,
      problema: problemas.get(b.clave),
    }));
  }, [layout, borrador, geometria, problemas]);

  const bloqueSeleccionado = borrador?.find((b) => b.clave === seleccionado) ?? null;

  const moverSeleccionado = useCallback(
    (dx: number, dy: number) => {
      if (seleccionado === null) return;
      setBorrador((bs) =>
        bs?.map((b) =>
          b.clave === seleccionado ? { ...b, origen: [ajustar(b.origen[0] + dx), ajustar(b.origen[1] + dy)] } : b,
        ) ?? null,
      );
    },
    [seleccionado],
  );

  const eliminarSeleccionado = useCallback(() => {
    if (seleccionado === null) return;
    setBorrador((bs) => bs?.filter((b) => b.clave !== seleccionado) ?? null);
    setSeleccionado(null);
  }, [seleccionado]);

  function cambiarInversor(inversor: number) {
    setBorrador((bs) => bs?.map((b) => (b.clave === seleccionado ? { ...b, inversor } : b)) ?? null);
  }

  function cambiarA(delta: number) {
    setBorrador((bs) =>
      bs?.map((b) =>
        b.clave === seleccionado ? { ...b, paneles_ancho: Math.max(1, b.paneles_ancho + delta) } : b,
      ) ?? null,
    );
  }

  // Teclado: Supr elimina, flechas mueven. No interfiere al escribir en un campo.
  useEffect(() => {
    if (!borrador) return;
    function alTeclear(e: KeyboardEvent) {
      const destino = e.target as HTMLElement;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(destino.tagName)) return;
      const paso = e.shiftKey ? 1 : PASO_TECLADO_M;
      const acciones: Record<string, () => void> = {
        Delete: eliminarSeleccionado,
        Backspace: eliminarSeleccionado,
        ArrowUp: () => moverSeleccionado(0, paso),
        ArrowDown: () => moverSeleccionado(0, -paso),
        ArrowLeft: () => moverSeleccionado(-paso, 0),
        ArrowRight: () => moverSeleccionado(paso, 0),
        Escape: () => setSeleccionado(null),
      };
      const accion = acciones[e.key];
      if (accion && seleccionado !== null) {
        e.preventDefault();
        accion();
      }
    }
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [borrador, seleccionado, eliminarSeleccionado, moverSeleccionado]);

  function empezarEdicion() {
    setError(null);
    setAviso(null);
    setConfirmarRegenerar(false);
    setBorrador(original);
    setSeleccionado(null);
  }

  function descartarEdicion() {
    setBorrador(null);
    setSeleccionado(null);
  }

  async function guardarEdicion() {
    if (!borrador) return;
    setError(null);
    setGuardando(true);
    try {
      const nuevo = await guardarBloques(
        proyectoId,
        borrador.map((b) => ({ origen: redondearMm(b.origen), paneles_ancho: b.paneles_ancho, inversor: b.inversor })),
      );
      setLayout(nuevo);
      setBorrador(null);
      setSeleccionado(null);
      setAviso(
        `Edición guardada (${cambios === 1 ? "1 cambio" : `${cambios} cambios`}). Se recalcularon los tipos de bloque, la potencia y la configuración eléctrica.`,
      );
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo guardar la edición"));
    } finally {
      setGuardando(false);
    }
  }

  /** "Reagrupar" del prototipo: reparte de nuevo los bloques entre los inversores. */
  async function reagrupar() {
    if (!layout) return;
    const aMano = layout.ediciones_manuales;
    setError(null);
    setAviso(null);
    setReagrupando(true);
    try {
      const nuevo = await reagruparLayout(proyectoId);
      setLayout(nuevo);
      setAviso(
        `Bloques repartidos entre ${nuevo.inversores.length} inversores.` +
          (aMano > 0 ? " Las ediciones de posición y tamaño se conservan." : ""),
      );
    } catch (e) {
      setError(mensajeDeError(e, "No se pudieron reagrupar los bloques"));
    } finally {
      setReagrupando(false);
    }
  }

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
        if (editarAlCargar.current && l && !l.desactualizado) {
          setBorrador(l.bloques.map((b, i) => ({ clave: i, origen: b.vertices[3], paneles_ancho: b.paneles_ancho, inversor: b.inversor })));
        }
        editarAlCargar.current = false;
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

  // ─── Caminos de acceso ───────────────────────────────

  function abrirFormCamino() {
    if (!terreno) return;
    setError(null);
    setAviso(null);
    const inicial: FormularioCamino = {
      direccion: "horizontal",
      posicion: posicionCentrada(terreno.vertices, "horizontal"),
      ancho: "4",
      tipo: TipoCamino.ACCESO,
    };
    setFormCamino(inicial);
    setFormCaminoInicial(inicial);
  }

  /** Tras cambiar un camino: terreno y layout nuevos (el layout queda desactualizado). */
  async function recargarTrasCamino() {
    const [t, l] = await Promise.all([obtenerTerreno(proyectoId), obtenerLayout(proyectoId)]);
    setTerreno(t);
    setLayout(l);
  }

  async function guardarCamino() {
    if (!terreno || !formCamino) return;
    if (terreno.vertices.length < 3) {
      setError("Define primero el contorno del terreno en el Paso 1.");
      return;
    }
    const posicion = aNumero(formCamino.posicion);
    const ancho = aNumero(formCamino.ancho);
    const extension = extensionEje(terreno.vertices, formCamino.direccion);
    if (posicion === null || Number.isNaN(posicion) || posicion < 0 || posicion > extension) {
      setError(`La posición del eje debe estar dentro del terreno: entre 0 y ${numero(extension)} m.`);
      return;
    }
    if (ancho === null || Number.isNaN(ancho) || ancho <= 0) {
      setError("El ancho del camino debe ser mayor que cero.");
      return;
    }
    setProcesandoCamino(true);
    setError(null);
    try {
      const nombre = nombreCamino(terreno.caminos.map((c) => c.nombre), formCamino.direccion);
      await agregarCamino(proyectoId, {
        nombre,
        tipo: formCamino.tipo,
        vertices: rectanguloCamino(terreno.vertices, { direccion: formCamino.direccion, posicion, ancho }),
      });
      await recargarTrasCamino();
      setFormCamino(null);
      setAviso(`${nombre} agregado.${layout ? " Vuelve a generar el layout para que lo respete." : ""}`);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo agregar el camino"));
    } finally {
      setProcesandoCamino(false);
    }
  }

  async function quitarCamino(caminoId: number, nombre: string | null) {
    if (!window.confirm(`¿Quitar ${nombre ?? "el camino"}?`)) return;
    setProcesandoCamino(true);
    setError(null);
    try {
      await eliminarCamino(proyectoId, caminoId);
      await recargarTrasCamino();
      setAviso(`${nombre ?? "Camino"} quitado.${layout ? " Vuelve a generar el layout." : ""}`);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo quitar el camino"));
    } finally {
      setProcesandoCamino(false);
    }
  }

  // ─── Camino dibujado en el mapa ──────────────────────

  function empezarCaminoMapa() {
    setError(null);
    setAviso(null);
    setFormCamino(null);
    setCaminoMapa({ eje: [], ancho: "4", tipo: TipoCamino.ACCESO, angulosRectos: true });
    setVistaElegida("mapa");
  }

  /** Punto del eje, ajustado a 90° o en línea con el tramo anterior si corresponde. */
  function puntoDelEje(c: CaminoEnDibujo, p: Punto): Punto {
    return c.angulosRectos ? ajustarAngulo(c.eje[c.eje.length - 2], c.eje[c.eje.length - 1], p) : p;
  }

  async function terminarCaminoMapa() {
    if (!terreno || !caminoMapa) return;
    const ancho = aNumero(caminoMapa.ancho);
    if (caminoMapa.eje.length < 2) {
      setError("Marca al menos dos puntos del eje del camino.");
      return;
    }
    if (ancho === null || ancho <= 0 || ancho > 50) {
      setError("El ancho del camino debe estar entre 0 y 50 m.");
      return;
    }
    const vertices = corredor(caminoMapa.eje, ancho);
    if (!esPoligonoSimple(vertices)) {
      setError("El camino se cruza consigo mismo: evita los giros tan cerrados o dibújalo en dos caminos.");
      return;
    }
    setProcesandoCamino(true);
    setError(null);
    try {
      const nombre = nombreCaminoDibujado(terreno.caminos.map((c) => c.nombre));
      await agregarCamino(proyectoId, { nombre, tipo: caminoMapa.tipo, vertices });
      await recargarTrasCamino();
      setCaminoMapa(null);
      setAviso(`${nombre} agregado (${numero(largoEje(caminoMapa.eje))} m de largo, ${numero(ancho)} m de ancho).${layout ? " Vuelve a generar el layout." : ""}`);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo agregar el camino"));
    } finally {
      setProcesandoCamino(false);
    }
  }

  /** "Editar bloques B" ("Ajustar B8" del prototipo): abre la edición con el primer bloque de ese tipo elegido. */
  function ajustarTipo(tipo: string) {
    if (!layout) return;
    const indice = layout.bloques.findIndex((b) => b.tipo === tipo);
    empezarEdicion();
    if (indice >= 0) setSeleccionado(indice);
  }

  function actualizar(campo: keyof Parametros, valor: string) {
    setParametros((p) => ({ ...p, [campo]: valor }));
  }

  async function generar(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setAviso(null);

    const resultado = aPeticion(parametros);
    if ("error" in resultado) {
      setError(resultado.error);
      return;
    }

    // Regenerar pisa las ediciones manuales: se pide confirmación una vez.
    if (layout && layout.ediciones_manuales > 0 && !confirmarRegenerar) {
      setConfirmarRegenerar(true);
      return;
    }

    setGenerando(true);
    setConfirmarRegenerar(false);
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

  /**
   * Todo lo de este paso que se perdería al salir: ediciones de bloques sin
   * guardar, un camino a medio cargar, parámetros cambiados sin volver a
   * generar y los datos del proyecto en edición.
   */
  // Punto del Paso 1: con él, el layout y los caminos se ven sobre la imagen satelital
  const ubicacion =
    proyecto && proyecto.latitud !== null && proyecto.longitud !== null
      ? { latitud: proyecto.latitud, longitud: proyecto.longitud }
      : null;

  const parametrosCambiados =
    JSON.stringify(aPeticion(parametros)) !==
    JSON.stringify(aPeticion(desdeLayout(layout, equipo?.potencia_objetivo_kwp ?? null)));
  const caminoACargar = formCamino !== null && JSON.stringify(formCamino) !== JSON.stringify(formCaminoInicial);
  const caminoDibujado = caminoMapa !== null && caminoMapa.eje.length > 0;
  const sinGuardar = borrador !== null || caminoACargar || caminoDibujado || parametrosCambiados || encabezadoSucio;
  useCambiosSinGuardar(sinGuardar);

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
  const fueraDeProporcion = layout?.tipos.filter((t) => !t.en_proporcion) ?? [];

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
          El terreno, los caminos o el equipo cambiaron después de generar este layout.
          Vuelve a generarlo para que refleje los datos actuales.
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
            <div className="grid gap-4 sm:grid-cols-3 xl:grid-cols-5">
              <Entrada etiqueta="Paneles en el largo (L)" ayuda="Par, en la pendiente">
                <input className={CAMPO} inputMode="numeric" aria-label="Paneles en el largo (L)" value={parametros.L} onChange={(e) => actualizar("L", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="Paneles en el ancho (A)" ayuda={`Vacío = compacto (${aCompactoTexto})`}>
                <input className={CAMPO} inputMode="numeric" aria-label="Paneles en el ancho (A)" placeholder={aCompactoTexto} value={parametros.A} onChange={(e) => actualizar("A", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="Tolerancia (%)" ayuda="Sobre A = 3 × L">
                <input className={CAMPO} inputMode="decimal" value={parametros.tolerancia} onChange={(e) => actualizar("tolerancia", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="Capacidad deseada (kWp)" ayuda="Opcional. Vacío = máximo">
                <input className={CAMPO} inputMode="decimal" placeholder="Máxima" value={parametros.kwp} onChange={(e) => actualizar("kwp", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="A mínimo" ayuda="Bloques más cortos no se generan">
                <input className={CAMPO} inputMode="numeric" aria-label="A mínimo" value={parametros.aMinimo} onChange={(e) => actualizar("aMinimo", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="Separación a lo largo (cm)" ayuda="Entre filas de la pendiente">
                <input className={CAMPO} inputMode="decimal" aria-label="Separación a lo largo (cm)" value={parametros.sepLargo} onChange={(e) => actualizar("sepLargo", e.target.value)} />
              </Entrada>
              <Entrada etiqueta="Separación entre paneles (cm)" ayuda="Clamp intermedio">
                <input className={CAMPO} inputMode="decimal" aria-label="Separación entre paneles (cm)" value={parametros.sepAncho} onChange={(e) => actualizar("sepAncho", e.target.value)} />
              </Entrada>
              <CamposPasillos
                columnas={parametros.pasilloColumnas}
                dentro={parametros.pasilloDentro}
                alNorte={parametros.orientacion === "norte"}
                onColumnas={(v) => actualizar("pasilloColumnas", v)}
                onDentro={(v) => actualizar("pasilloDentro", v)}
              />
              <div className="sm:col-span-2">
                <Entrada etiqueta="Orientación de los bloques" ayuda="Alineado al terreno prueba cada lado y se queda con el que más paneles mete">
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
                {layout?.paneles_por_orientacion && !layout.desactualizado && (!layout.capacidad || !layout.capacidad.cabe) && (
                  <p role="status" className="mt-1 text-xs text-acero-500">
                    Con este terreno entran como máximo {numero(layout.paneles_por_orientacion.norte, 0)} paneles siguiendo el norte y{" "}
                    {numero(layout.paneles_por_orientacion.terreno, 0)} alineados al terreno.
                  </p>
                )}
              </div>
            </div>
            {indicadorBloque && (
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
            {confirmarRegenerar ? (
              <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <p>
                  Este layout tiene <strong>{layout?.ediciones_manuales} edición(es) manual(es)</strong>. Volver a
                  generarlo las reemplaza por completo.
                </p>
                <div className="mt-3 flex justify-end gap-2">
                  <button type="button" onClick={() => setConfirmarRegenerar(false)} className="rounded-lg border border-amber-400 px-4 py-1.5 text-sm hover:bg-amber-100">
                    Cancelar
                  </button>
                  <button type="submit" disabled={generando} className="rounded-lg bg-amber-500 px-4 py-1.5 text-sm font-semibold text-acero-50 hover:bg-amber-400 disabled:opacity-50">
                    {generando ? "Generando…" : "Sí, volver a generar"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 flex items-center justify-end gap-3">
                {borrador && <span className="text-xs text-acero-500">Termina o descarta la edición para regenerar.</span>}
                <button
                  type="submit"
                  disabled={!puedeGenerar || generando || borrador !== null}
                  className="rounded-lg bg-solar-500 px-5 py-2 text-sm font-semibold text-acero-50 transition hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {generando ? "Generando…" : layout ? "Volver a generar" : "Generar layout"}
                </button>
              </div>
            )}
          </form>

          {/* ─── Barra de edición (SQ-64) ─────────────────── */}
          {layout && !borrador && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-acero-200 bg-superficie px-5 py-3">
              <p className="text-sm text-acero-600">
                {layout.ediciones_manuales > 0
                  ? `${layout.ediciones_manuales} edición(es) manual(es) desde la última generación.`
                  : "Puedes ajustar a mano los bloques que generó el sistema."}
              </p>
              <button
                type="button"
                onClick={empezarEdicion}
                disabled={layout.desactualizado}
                title={layout.desactualizado ? "Vuelve a generar el layout antes de editarlo" : undefined}
                className="rounded-lg border border-solar-500 px-4 py-1.5 text-sm font-semibold text-solar-700 transition hover:bg-solar-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Editar bloques
              </button>
            </div>
          )}

          {borrador && (
            <div className="rounded-xl border border-solar-300 bg-solar-50 px-5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-sm text-solar-900">
                  <p className="font-semibold">Modo edición</p>
                  <p className="text-xs">
                    Arrastra un bloque para moverlo. Flechas: 10 cm (con Shift, 1 m). Supr: eliminar.
                    {cantidadInversores > 1 && " Para pasar un bloque a otro inversor, selecciónalo y elige el inversor."}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-acero-600">
                    {cambios} cambio(s)
                    {problemas.size > 0 && <span className="ml-2 font-semibold text-red-700">· {problemas.size} bloque(s) con problemas</span>}
                  </span>
                  <button type="button" onClick={descartarEdicion} className="rounded-lg border border-acero-300 bg-superficie px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100">
                    Descartar
                  </button>
                  <button
                    type="button"
                    onClick={() => void unaVez("bloques", guardarEdicion)}
                    disabled={guardando || cambios === 0 || problemas.size > 0 || borrador.length === 0}
                    title={problemas.size > 0 ? "Corrige los bloques en rojo antes de guardar" : undefined}
                    className="rounded-lg bg-solar-500 px-4 py-1.5 text-sm font-semibold text-acero-50 hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {guardando ? "Guardando…" : "Guardar cambios"}
                  </button>
                </div>
              </div>

              {bloqueSeleccionado && (
                <div className="mt-3 flex flex-wrap items-center gap-4 border-t border-solar-200 pt-3 text-sm">
                  <span className="font-medium text-acero-800">
                    Bloque {dibujo.find((d) => d.clave === bloqueSeleccionado.clave)?.tipo} ·{" "}
                    {layout?.parametros.paneles_largo} × {bloqueSeleccionado.paneles_ancho}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="text-xs text-acero-500">A:</span>
                    <button type="button" onClick={() => cambiarA(-1)} disabled={bloqueSeleccionado.paneles_ancho <= 1} className="h-7 w-7 rounded border border-acero-300 bg-superficie text-acero-700 hover:bg-acero-100 disabled:opacity-40" aria-label="Quitar un panel en A">
                      −
                    </button>
                    <span className="w-8 text-center font-mono">{bloqueSeleccionado.paneles_ancho}</span>
                    <button type="button" onClick={() => cambiarA(1)} className="h-7 w-7 rounded border border-acero-300 bg-superficie text-acero-700 hover:bg-acero-100" aria-label="Agregar un panel en A">
                      +
                    </button>
                  </span>
                  {cantidadInversores > 1 && (
                    <label className="flex items-center gap-1.5 text-xs text-acero-500">
                      Inversor:
                      <select
                        className="rounded border border-acero-300 bg-superficie px-2 py-1 text-sm text-acero-800"
                        value={bloqueSeleccionado.inversor}
                        onChange={(e) => cambiarInversor(Number(e.target.value))}
                      >
                        {Array.from({ length: cantidadInversores }, (_, i) => (
                          <option key={i} value={i}>
                            Inversor {i + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <button type="button" onClick={eliminarSeleccionado} className="text-sm text-red-700 hover:underline">
                    Eliminar bloque
                  </button>
                  {problemas.get(bloqueSeleccionado.clave) && (
                    <span className="text-xs font-semibold text-red-700">{problemas.get(bloqueSeleccionado.clave)}</span>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ─── Caminos de acceso ───────────────────────── */}
          {terreno && (
            <div className="rounded-xl border border-acero-200 bg-superficie p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold tracking-wider text-acero-400">CAMINOS DE ACCESO</h2>
                {!formCamino && !caminoMapa && (
                  <div className="flex gap-2">
                  {ubicacion && (
                    <button
                      type="button"
                      onClick={empezarCaminoMapa}
                      disabled={procesandoCamino || borrador !== null}
                      className="rounded-md bg-solar-500 px-2.5 py-1 text-xs font-semibold text-acero-50 hover:bg-solar-600 disabled:opacity-50"
                    >
                      Dibujar en el mapa
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={abrirFormCamino}
                    disabled={procesandoCamino || borrador !== null}
                    className="rounded-md border border-solar-500 px-2.5 py-1 text-xs font-semibold text-solar-700 hover:bg-solar-50 disabled:opacity-50"
                  >
                    + Agregar
                  </button>
                  </div>
                )}
              </div>

              {caminoMapa && (
                <div className="mt-3 space-y-3 rounded-lg border border-solar-300 bg-solar-50/40 p-3" aria-label="Dibujo del camino">
                  <p className="text-xs text-acero-600">
                    Haz clic en el mapa para marcar el eje del camino: dos puntos para uno recto, más para uno con curvas. Puede
                    empezar y terminar fuera del terreno.
                  </p>
                  <div className="flex flex-wrap items-end gap-3">
                    <Entrada etiqueta="Ancho del camino (m)">
                      <input
                        className={`${CAMPO} w-24`}
                        inputMode="decimal"
                        value={caminoMapa.ancho}
                        onChange={(e) => setCaminoMapa((c) => (c ? { ...c, ancho: e.target.value } : c))}
                      />
                    </Entrada>
                    <Entrada etiqueta="Tipo de camino" ayuda={AYUDA_TIPO_CAMINO[caminoMapa.tipo]}>
                      <select className={CAMPO} value={caminoMapa.tipo} onChange={(e) => setCaminoMapa((c) => (c ? { ...c, tipo: e.target.value as TipoCamino } : c))}>
                        {Object.values(TipoCamino).map((tc) => (
                          <option key={tc} value={tc}>
                            {ETIQUETAS_TIPO_CAMINO[tc]}
                          </option>
                        ))}
                      </select>
                    </Entrada>
                    <label className="flex items-center gap-2 pb-2 text-sm text-acero-600">
                      <input
                        type="checkbox"
                        className="accent-solar-500"
                        checked={caminoMapa.angulosRectos}
                        onChange={(e) => setCaminoMapa((c) => (c ? { ...c, angulosRectos: e.target.checked } : c))}
                      />
                      Ajustar a 90°
                    </label>
                    <span className="pb-2 text-xs text-acero-500" data-testid="largo-camino">
                      {caminoMapa.eje.length} punto{caminoMapa.eje.length === 1 ? "" : "s"} · {numero(largoEje(caminoMapa.eje))} m de largo
                    </span>
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCaminoMapa((c) => (c ? { ...c, eje: c.eje.slice(0, -1) } : c))}
                      disabled={caminoMapa.eje.length === 0 || procesandoCamino}
                      className="rounded-lg border border-acero-300 px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100 disabled:opacity-40"
                    >
                      Deshacer punto
                    </button>
                    <button
                      type="button"
                      onClick={() => setCaminoMapa(null)}
                      disabled={procesandoCamino}
                      className="rounded-lg border border-acero-300 px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100"
                    >
                      Cancelar camino
                    </button>
                    <button
                      type="button"
                      onClick={() => void unaVez("terminar-camino", terminarCaminoMapa)}
                      disabled={caminoMapa.eje.length < 2 || procesandoCamino}
                      className="rounded-lg bg-solar-500 px-3 py-1.5 text-sm font-semibold text-acero-50 hover:bg-solar-600 disabled:opacity-50"
                    >
                      {procesandoCamino ? "Agregando…" : "Terminar camino"}
                    </button>
                  </div>
                </div>
              )}

              {terreno.caminos.length === 0 && !formCamino && !caminoMapa && (
                <p className="mt-3 text-sm text-acero-500">Sin caminos: los bloques ocupan todo el terreno útil.</p>
              )}
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {terreno.caminos.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
                    <span>
                      <span className="block text-sm font-medium text-amber-900">{c.nombre ?? "Camino"}</span>
                      <span className="block text-xs text-amber-800">
                        {describirCamino(c.nombre, c.vertices)} · {ETIQUETAS_TIPO_CAMINO[c.tipo]}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void unaVez(`quitar-camino-${c.id}`, () => quitarCamino(c.id, c.nombre))}
                      disabled={procesandoCamino || borrador !== null}
                      className="text-xs text-acero-500 hover:text-red-600 disabled:opacity-50"
                    >
                      Quitar
                    </button>
                  </li>
                ))}
              </ul>

              {formCamino && (
                <div className="mt-3 space-y-3 rounded-lg border border-acero-200 p-3">
                  <div className="grid grid-cols-2 gap-2">
                    {(["horizontal", "vertical"] as const).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setFormCamino((f) => {
                            if (!f || !terreno || f.direccion === d) return f;
                            // Si la posición sigue en el centro del otro eje, se centra en el nuevo
                            const centrada = f.posicion === posicionCentrada(terreno.vertices, f.direccion);
                            return { ...f, direccion: d, posicion: centrada ? posicionCentrada(terreno.vertices, d) : f.posicion };
                          })
                        }
                        className={[
                          "rounded-lg border px-3 py-1.5 text-sm transition",
                          formCamino.direccion === d ? "border-solar-500 bg-solar-50 text-solar-700" : "border-acero-300 text-acero-700 hover:bg-acero-100",
                        ].join(" ")}
                      >
                        {d === "horizontal" ? "Horizontal" : "Vertical"}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Entrada etiqueta={formCamino.direccion === "horizontal" ? "Eje desde abajo (m)" : "Eje desde la izquierda (m)"}>
                      <input className={CAMPO} inputMode="decimal" value={formCamino.posicion} onChange={(e) => setFormCamino((f) => (f ? { ...f, posicion: e.target.value } : f))} />
                    </Entrada>
                    <Entrada etiqueta="Ancho (m)">
                      <input className={CAMPO} inputMode="decimal" value={formCamino.ancho} onChange={(e) => setFormCamino((f) => (f ? { ...f, ancho: e.target.value } : f))} />
                    </Entrada>
                  </div>
                  <Entrada etiqueta="Tipo" ayuda={AYUDA_TIPO_CAMINO[formCamino.tipo]}>
                    <select className={CAMPO} value={formCamino.tipo} onChange={(e) => setFormCamino((f) => (f ? { ...f, tipo: e.target.value as TipoCamino } : f))}>
                      {Object.values(TipoCamino).map((t) => (
                        <option key={t} value={t}>
                          {ETIQUETAS_TIPO_CAMINO[t]}
                        </option>
                      ))}
                    </select>
                  </Entrada>
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setFormCamino(null)} className="rounded-lg border border-acero-300 px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100">
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={() => void unaVez("agregar-camino", guardarCamino)}
                      disabled={procesandoCamino}
                      className="rounded-lg bg-solar-500 px-3 py-1.5 text-sm font-semibold text-acero-50 hover:bg-solar-600 disabled:opacity-50"
                    >
                      {procesandoCamino ? "Agregando…" : "Agregar camino"}
                    </button>
                  </div>
                </div>
              )}
              <p className="mt-3 text-xs text-acero-400">
                {ubicacion
                  ? "Dibuja el camino sobre el mapa o agrégalo recto, de borde a borde del terreno. El área útil descuenta solo lo que cae dentro."
                  : "Los caminos se trazan rectos, de borde a borde del terreno; el área útil descuenta solo lo que cae dentro. Para dibujarlos sobre el mapa, ubica el proyecto en el Paso 1."}
              </p>
            </div>
          )}

          {terreno && (
            <PestanasPlano3D
              sin3D={borrador !== null ? "Termina la edición para ver el 3D" : undefined}
              vista={vistaElegida ?? (ubicacion ? "mapa" : "plano")}
              onVista={setVistaElegida}
              bloqueadas={caminoMapa ? "Termina o cancela el camino" : undefined}
              mapa={
                ubicacion ? (
                  <MapaLayout
                    ubicacion={ubicacion}
                    orientacionNorte={terreno.orientacion_norte}
                    terreno={terreno.vertices}
                    caminos={terreno.caminos}
                    bloques={dibujo}
                    dibujo={
                      caminoMapa
                        ? {
                            eje: caminoMapa.eje,
                            ancho: aNumero(caminoMapa.ancho) ?? 0,
                            vistaPrevia: (p) => puntoDelEje(caminoMapa, p),
                            onPunto: (p) => setCaminoMapa((c) => (c ? { ...c, eje: [...c.eje, puntoDelEje(c, p)] } : c)),
                          }
                        : null
                    }
                  />
                ) : undefined
              }
              datos3d={{
                terreno: terreno.vertices,
                caminos: terreno.caminos.map((c) => c.vertices),
                bloques: dibujo,
                anguloMontaje: equipo?.angulo_montaje ?? null,
                orientacionNorte: terreno.orientacion_norte,
              }}
              plano={
                <VistaLayout
                  terreno={terreno.vertices}
                  caminos={terreno.caminos.map((c) => c.vertices)}
                  caminosGuia={terreno.caminos.map((c) => c.tipo !== TipoCamino.ACCESO)}
                  bloques={dibujo}
                  orientacionNorte={terreno.orientacion_norte}
                  desactualizado={layout?.desactualizado}
                  inversores={cantidadInversores}
                  editable={borrador !== null}
                  seleccionado={seleccionado}
                  onSeleccionar={setSeleccionado}
                  onIniciarArrastre={(clave) => {
                    origenAlArrastrar.current = borrador?.find((b) => b.clave === clave)?.origen ?? null;
                  }}
                  onArrastrar={(clave, [dx, dy]) => {
                    const base = origenAlArrastrar.current;
                    // Zona muerta: un clic para seleccionar no debe mover el bloque
                    if (!base || Math.hypot(dx, dy) < ZONA_MUERTA_M) return;
                    setBorrador((bs) =>
                      bs?.map((b) => (b.clave === clave ? { ...b, origen: [ajustar(base[0] + dx), ajustar(base[1] + dy)] } : b)) ?? null,
                    );
                  }}
                />
              }
            />
          )}
        </div>

        {/* ─── Resultados ───────────────────────────────── */}
        <aside className="space-y-5 self-start lg:sticky lg:top-6 lg:max-h-[calc(100vh-7rem)] lg:overflow-y-auto lg:pr-1">
          {/* ─── Resumen (prototipo) ─────────────────────── */}
          <div className="grid grid-cols-2 gap-3">
            {[
              { etiqueta: "paneles", valor: layout ? numero(layout.total_paneles, 0) : "–", clase: "text-sky-800" },
              { etiqueta: "kWp", valor: layout ? numero(layout.potencia_kwp, 1) : "–", clase: "text-green-800" },
              { etiqueta: "bloques", valor: layout ? numero(layout.bloques.length, 0) : "–", clase: "text-acero-900" },
              {
                etiqueta: fueraDeProporcion.length === 1 ? "advertencia" : "advertencias",
                valor: layout ? String(fueraDeProporcion.length) : "–",
                clase: fueraDeProporcion.length ? "text-amber-700" : "text-acero-900",
              },
            ].map((d) => (
              <div key={d.etiqueta} className="rounded-xl border border-acero-200 bg-superficie px-4 py-3">
                <p className={`text-xl font-bold ${d.clase}`}>{d.valor}</p>
                <p className="text-xs text-acero-500">{d.etiqueta}</p>
              </div>
            ))}
          </div>

          {/* ─── Bloques por inversor (prototipo: "BLOQUES · REAGRUPAR") ─── */}
          {layout && (
            <div className="rounded-xl border border-acero-200 bg-superficie p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold tracking-wider text-acero-400">BLOQUES POR INVERSOR</h2>
                <button
                  type="button"
                  onClick={() => void unaVez("reagrupar", reagrupar)}
                  disabled={reagrupando || borrador !== null || layout.desactualizado || layout.inversores.length < 2}
                  title={
                    layout.inversores.length < 2
                      ? "Con un solo inversor todos los bloques van a él"
                      : "Reparte de nuevo los bloques en proporción a la potencia de cada inversor"
                  }
                  className="text-xs font-semibold text-solar-700 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {reagrupando ? "Reagrupando…" : "Reagrupar"}
                </button>
              </div>
              <ul className="mt-3 space-y-2">
                {layout.inversores.map((inv, i) => (
                  <li key={inv.numero} className="flex items-center justify-between gap-3 rounded-lg border border-acero-200 px-3 py-2">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className={`h-3 w-3 shrink-0 rounded-sm ${colorInversor(i).muestra}`} aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-acero-800">
                          Inversor {inv.numero} · {inv.marca} {inv.modelo}
                        </span>
                        <span className="block text-xs text-acero-500">
                          {inv.bloques} bloque{inv.bloques === 1 ? "" : "s"} · {numero(inv.paneles, 0)} paneles ·{" "}
                          {numero(inv.potencia_kwp, 1)} kWp
                        </span>
                      </span>
                    </span>
                    <span className={`shrink-0 text-xs font-semibold ${colorInversor(i).texto}`}>
                      {numero(inv.potencia_kw, 1)} kW
                    </span>
                  </li>
                ))}
              </ul>
              {layout.analisis_inversores && layout.analisis_inversores.estado !== "normal" && (
                <p className="mt-3 text-xs text-amber-800">
                  {layout.analisis_inversores.estado === "reserva"
                    ? "Los inversores tienen más potencia que estos paneles: queda espacio para agregar paneles más adelante."
                    : `Estos paneles tienen ${numero(layout.analisis_inversores.relacion_dc_ac, 1)} veces la potencia de los inversores: en las horas de más sol se perdería energía. Se sugieren ${layout.analisis_inversores.sugeridos} inversores.`}{" "}
                  <Link to={rutaPaso(proyecto.id, 2)} className="font-semibold underline">
                    Ajustar en el Paso 2
                  </Link>
                </p>
              )}
            </div>
          )}

          {/* ─── Proporción antisísmica (prototipo) ──────── */}
          {layout && !borrador && fueraDeProporcion.map((t) => (
            <AvisoNoCompacto
              key={t.tipo}
              tipo={t.tipo}
              repeticiones={t.repeticiones}
              largo={t.paneles_largo}
              ancho={t.paneles_ancho}
              tolerancia={layout.parametros.tolerancia_proporcion}
              accion={t.repeticiones === 1 ? "editarlo" : "editarlos"}
            >
              <button
                type="button"
                onClick={() => ajustarTipo(t.tipo)}
                disabled={layout.desactualizado}
                className="mt-2 rounded-md border border-amber-400 px-2.5 py-1 text-xs font-medium hover:bg-amber-100 disabled:opacity-50"
              >
                {t.repeticiones === 1 ? `Editar bloque ${t.tipo}` : `Editar bloques ${t.tipo}`}
              </button>
            </AvisoNoCompacto>
          ))}

          {borrador && (
            <p className="rounded-lg bg-solar-50 px-3 py-2 text-xs text-solar-800">
              Mientras editas, estos resultados son los del layout guardado. Se recalculan al guardar.
            </p>
          )}
          {!layout ? (
            <div className="rounded-xl border border-dashed border-acero-300 bg-superficie p-5 text-sm text-acero-500">
              Genera el layout para ver los bloques, la potencia instalada y la configuración eléctrica.
            </div>
          ) : (
            <>
              <Tarjeta titulo="Planta">
                <p className="mt-3 text-3xl font-bold text-acero-900">
                  {numero(layout.potencia_kwp, 1)}
                  <span className="ml-2 text-sm font-normal text-acero-500">kWp</span>
                </p>
                <dl className="mt-3 space-y-2">
                  <Fila nombre="Paneles" valor={numero(layout.total_paneles, 0)} />
                  <Fila nombre="Bloques" valor={numero(layout.bloques.length, 0)} />
                  <Fila nombre="Área útil" valor={formatearArea(layout.area_util_m2)} />
                  <Fila
                    nombre="Ocupación"
                    valor={`${numero((100 * layout.area_ocupada_m2) / layout.area_util_m2, 1)} %`}
                  />
                </dl>
              </Tarjeta>

              {layout.capacidad && (
                <Tarjeta titulo="Capacidad deseada">
                  <span
                    className={[
                      "mt-3 inline-block rounded-full px-2.5 py-0.5 text-xs font-medium",
                      layout.capacidad.cabe ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-900",
                    ].join(" ")}
                  >
                    {layout.capacidad.cabe ? "Cabe en el terreno" : "No cabe"}
                  </span>
                  <dl className="mt-3 space-y-2">
                    <Fila nombre="Deseada" valor={`${numero(layout.capacidad.deseada_kwp, 1)} kWp`} />
                    <Fila nombre="Instalada" valor={`${numero(layout.capacidad.instalada_kwp, 1)} kWp`} />
                    <Fila nombre="Máxima del terreno" valor={`${numero(layout.capacidad.maxima_kwp, 1)} kWp`} />
                    {layout.capacidad.cabe && (
                      <Fila nombre="Espacio remanente" valor={`${numero(layout.capacidad.remanente_kwp, 1)} kWp`} />
                    )}
                  </dl>
                </Tarjeta>
              )}

              <Tarjeta titulo="Bloques por tipo">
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
                {fueraDeProporcion.length > 0 && (
                  <p className="mt-3 text-xs text-amber-800">
                    Los tipos en ámbar no son compactos: se apartan más de{" "}
                    {numero(layout.parametros.tolerancia_proporcion * 100, 0)} % de A = 3 × L. Es una
                    recomendación antisísmica; se pueden confirmar igual.
                  </p>
                )}
                <dl className="mt-4 space-y-2 border-t border-acero-200 pt-3">
                  <Fila
                    nombre="Bloque"
                    valor={`${layout.parametros.paneles_largo} × ${layout.paneles_ancho_ideal}${layout.bloque_compacto ? " (compacto)" : " (no compacto)"}`}
                  />
                  <Fila
                    nombre="Separación entre paneles"
                    valor={`${numero((layout.parametros.separacion_paneles_largo_m ?? 0) * 100, 1)} cm a lo largo · ${numero((layout.parametros.separacion_paneles_ancho_m ?? 0) * 100, 1)} cm entre paneles`}
                  />
                  <Fila nombre="Medidas en planta" valor={`${numero(layout.largo_bloque_m)} × ${numero(layout.ancho_bloque_m)} m`} />
                  <Fila nombre="Pasillo entre columnas" valor={`${numero(layout.separacion_este_oeste_m)} m`} />
                  <Fila nombre="Pasillo dentro de la columna" valor={`${numero(layout.separacion_norte_sur_m)} m`} />
                </dl>
              </Tarjeta>

              <Tarjeta titulo="Configuración eléctrica">
                {layout.inversores.length === 0 ? (
                  <p className="mt-2 text-sm text-acero-500">Configura los inversores en el Paso 2.</p>
                ) : (
                  <ul className="mt-3 space-y-4">
                    {layout.inversores.map((inv, i) => (
                      <li key={inv.numero}>
                        <p className="flex items-center gap-2 text-sm font-medium text-acero-800">
                          <span className={`h-2.5 w-2.5 rounded-full ${colorInversor(i).muestra}`} aria-hidden />
                          Inversor {inv.numero}
                        </p>
                        <dl className="mt-1.5 space-y-1.5">
                          {inv.strings != null && (
                            <Fila
                              nombre="Strings"
                              valor={`${inv.strings} de ${inv.paneles_por_string} paneles (rango ${inv.paneles_por_string_min}–${inv.paneles_por_string_max})`}
                            />
                          )}
                          {!!inv.paneles_sin_string && <Fila nombre="Paneles sin string completo" valor={inv.paneles_sin_string} />}
                          {inv.strings_por_mppt != null && <Fila nombre="Strings por MPPT" valor={inv.strings_por_mppt} />}
                          {inv.relacion_dc_ac != null && inv.paneles > 0 && (
                            <Fila nombre="Relación DC/AC" valor={`${numero(inv.relacion_dc_ac)} (kWp / kW)`} />
                          )}
                        </dl>
                        {inv.compatible ? (
                          <span className="mt-2 inline-block rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800">
                            Configuración válida
                          </span>
                        ) : (
                          <p className={["mt-1.5 text-xs", inv.compatible === false ? "text-red-700" : "text-acero-500"].join(" ")}>
                            {inv.motivo}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <dl className="mt-4 space-y-2 border-t border-acero-200 pt-3">
                  <Fila
                    nombre="Relación DC/AC"
                    valor={layout.analisis_inversores ? numero(layout.analisis_inversores.relacion_dc_ac, 2) : "—"}
                  />
                  <Fila nombre="Inversores sugeridos (modelo del inversor 1)" valor={layout.inversores_sugeridos} />
                </dl>
              </Tarjeta>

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
        atras={{ etiqueta: "\u2190 Anterior", onClick: () => void navegar(rutaPaso(proyectoId, 2)) }}
        resumen={
          layout
            ? `${numero(layout.total_paneles, 0)} paneles · ${numero(layout.potencia_kwp, 1)} kWp · ${layout.bloques.length} bloques`
            : "Genera el layout para continuar"
        }
        adelante={{
          etiqueta: "Confirmar layout \u2192",
          deshabilitado: !layout || layout.desactualizado || borrador !== null,
          titulo: !layout
            ? "Genera el layout antes de confirmarlo"
            : layout.desactualizado
              ? "Vuelve a generar el layout antes de confirmarlo"
              : borrador !== null
                ? "Guarda o descarta la edición de bloques"
                : undefined,
          // Con cambios sin guardar, useCambiosSinGuardar pregunta antes de salir
          onClick: () => void navegar(`/generar/${proyectoId}/confirmacion`),
        }}
      />
    </div>
  );
}
