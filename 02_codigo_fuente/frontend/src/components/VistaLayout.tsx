/**
 * Plano del layout (RF-03): terreno, caminos y bloques.
 *
 * Usa el mismo sistema de coordenadas que EditorPoligonos (metros, grupo
 * con `scale(1, -1)` para que el norte quede arriba), así que el terreno
 * se ve igual en las dos pestañas.
 *
 * Con `editable` (pedido de Santi del 17 de diciembre), un clic elige un
 * bloque y arrastrarlo lo mueve. El componente no decide nada: informa el
 * desplazamiento en metros y la página actualiza el borrador y lo valida.
 * Un bloque con `problema` sale en rojo.
 *
 * Cada bloque muestra sus paneles: L filas en la pendiente y A paneles a
 * lo largo de la fila, como en el plano de AutoCAD (revisión con
 * HEXtructure del 17 de noviembre de 2026).
 *
 * Colores: con `inversores` (Paso 3), cada bloque con el color del inversor
 * al que va, como en el Paso 2, y la leyenda dice cuántos bloques y paneles
 * van a cada uno; la letra del tipo va dentro del bloque. Sin `inversores`
 * (confirmación, historial), todos del mismo color. Los no compactos (A
 * lejos de 3 × L) llevan además un borde ámbar punteado. Los caminos solo
 * aparecen en proyectos que los tenían antes de la revisión.
 *
 * La leyenda va debajo del dibujo y no encima: en el caso de referencia tapaba el
 * bloque de abajo (pruebas E2E del 13 de diciembre).
 */

import { useRef, type PointerEvent } from "react";

import { LeyendaInversores, type InversorLeyenda } from "@/components/LeyendaInversores";
import type { Punto } from "@/types/api";
import { divisionesPaneles } from "@/utils/bloque";
import { encuadre, marcas, pasoCuadricula } from "@/utils/geometria";
import { colorInversor } from "@/utils/inversores";
import { inversoresEnPasillos, type InversorFijo } from "@/utils/pasillosInversores";

export interface BloqueDibujo {
  clave: number;
  vertices: Punto[];
  tipo: string;
  paneles_largo: number;
  paneles_ancho: number;
  en_proporcion: boolean;
  /** Inversor al que va: 0 = Inversor 1. Solo se usa con `inversores`. */
  inversor?: number;
  /** Por qué no se puede guardar (mientras se edita): sale en rojo */
  problema?: string;
}

interface Props {
  terreno: Punto[];
  caminos: Punto[][];
  /** Por cada camino, si es interno o de mantenimiento (los bloques se pegan a él): va punteado */
  caminosGuia?: boolean[];
  bloques: BloqueDibujo[];
  /** Grados del norte en sentido horario desde +Y. Null = sin definir. */
  orientacionNorte: number | null;
  /** Atenúa los bloques cuando el layout ya no corresponde a los datos */
  desactualizado?: boolean;
  /** Con esto, los bloques se pintan por inversor y la leyenda los cuenta */
  inversores?: InversorLeyenda[];
  /**
   * Pasillo normal entre columnas (m). Con él y con `inversores`, cada
   * inversor se dibuja en el pasillo de inversores más cercano a sus bloques.
   */
  separacionColumnas?: number;
  /** Inversores colocados a mano (Lenin, 23 de diciembre): mandan sobre el pasillo */
  inversoresFijos?: InversorFijo[];
  /** Inversores que no se pueden guardar donde están (encima de un bloque): salen en rojo */
  inversoresConProblema?: Set<number>;

  // Mover bloques a mano
  editable?: boolean;
  seleccionado?: number | null;
  onSeleccionar?: (clave: number | null) => void;
  onIniciarArrastre?: (clave: number) => void;
  /** Desplazamiento total desde que empezó el arrastre, en metros del terreno */
  onArrastrar?: (clave: number, desplazamiento: Punto) => void;
  /** Al empezar a arrastrar un inversor: dónde estaba su centro */
  onIniciarArrastreInversor?: (inversor: number, centro: Punto) => void;
  onArrastrarInversor?: (inversor: number, desplazamiento: Punto) => void;
}

const puntos = (vertices: Punto[]) => vertices.map(([x, y]) => `${x},${y}`).join(" ");

function centro(vertices: Punto[]): Punto {
  const n = vertices.length;
  return [
    vertices.reduce((s, [x]) => s + x, 0) / n,
    vertices.reduce((s, [, y]) => s + y, 0) / n,
  ];
}

/** Lado más corto del bloque: decide si la letra entra adentro. */
function ladoMenor(vertices: Punto[]): number {
  const [a, b, c] = vertices;
  return Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]));
}

const CLASE_BLOQUE = "fill-sky-600/80 stroke-sky-300";

export function VistaLayout({
  terreno,
  caminos,
  caminosGuia,
  bloques,
  orientacionNorte,
  desactualizado,
  inversores,
  separacionColumnas,
  inversoresFijos = [],
  inversoresConProblema,
  editable = false,
  seleccionado = null,
  onSeleccionar,
  onIniciarArrastre,
  onArrastrar,
  onIniciarArrastreInversor,
  onArrastrarInversor,
}: Props) {
  const grupo = useRef<SVGGElement>(null);
  // Arrastre en curso: qué bloque o inversor y dónde empezó, en metros del terreno
  const arrastre = useRef<{ clave: number; inicio: Punto; inversor?: boolean } | null>(null);
  const porInversor = (inversores?.length ?? 0) > 0;
  const clase = (b: BloqueDibujo) => {
    if (b.problema) return "fill-red-500/70 stroke-red-800";
    if (!porInversor) return CLASE_BLOQUE;
    const color = colorInversor(b.inversor ?? 0);
    return `${color.relleno} ${color.borde}`;
  };
  const lim = encuadre([...terreno, ...caminos.flat()], { ancho: 1, alto: 1 });
  const ancho = lim.maxX - lim.minX;
  const alto = lim.maxY - lim.minY;
  const extension = Math.max(ancho, alto);
  const paso = pasoCuadricula(extension);
  const fuente = extension / 45;
  // Los inversores, uno detrás de otro en el pasillo ancho (fotos de plantas armadas, 22 de diciembre)
  // Lenin (23 de diciembre): también se colocan a mano; mientras se edita salen todos para poder moverlos
  const cajasInversor =
    porInversor && (separacionColumnas !== undefined || inversoresFijos.length > 0 || editable)
      ? inversoresEnPasillos(bloques, separacionColumnas ?? Infinity, {
          largoMinimo: extension / 35,
          fijos: inversoresFijos,
          todos: editable,
        })
      : [];

  /** Pantalla → metros del terreno, invirtiendo la matriz del grupo volteado. */
  function aTerreno(evento: PointerEvent): Punto | null {
    const matriz = grupo.current?.getScreenCTM();
    if (!matriz) return null;
    const p = new DOMPoint(evento.clientX, evento.clientY).matrixTransform(matriz.inverse());
    return [p.x, p.y];
  }

  function alPresionarBloque(evento: PointerEvent<SVGPolygonElement>, clave: number) {
    if (!editable) return;
    evento.stopPropagation();
    onSeleccionar?.(clave);
    const inicio = aTerreno(evento);
    if (!inicio) return;
    onIniciarArrastre?.(clave);
    arrastre.current = { clave, inicio };
    (evento.currentTarget.ownerSVGElement ?? evento.currentTarget).setPointerCapture?.(evento.pointerId);
  }

  function alPresionarInversor(evento: PointerEvent<SVGPolygonElement>, inversor: number, centroActual: Punto) {
    if (!editable) return;
    evento.stopPropagation();
    const inicio = aTerreno(evento);
    if (!inicio) return;
    onIniciarArrastreInversor?.(inversor, centroActual);
    arrastre.current = { clave: inversor, inicio, inversor: true };
    (evento.currentTarget.ownerSVGElement ?? evento.currentTarget).setPointerCapture?.(evento.pointerId);
  }

  function alMover(evento: PointerEvent<SVGSVGElement>) {
    const a = arrastre.current;
    if (!a) return;
    const actual = aTerreno(evento);
    if (!actual) return;
    const desplazamiento: Punto = [actual[0] - a.inicio[0], actual[1] - a.inicio[1]];
    if (a.inversor) onArrastrarInversor?.(a.clave, desplazamiento);
    else onArrastrar?.(a.clave, desplazamiento);
  }

  const soltar = () => {
    arrastre.current = null;
  };

  return (
    <div className="flex h-[560px] w-full flex-col overflow-hidden rounded-xl border border-acero-200 bg-superficie">
      <div className="relative min-h-0 flex-1">
        <svg
          viewBox={`${lim.minX} ${-lim.maxY} ${ancho} ${alto}`}
          preserveAspectRatio="xMidYMid meet"
          className={["h-full w-full select-none", editable ? "touch-none" : ""].join(" ")}
          role="img"
          aria-label="Plano del layout solar"
          onPointerMove={alMover}
          onPointerUp={soltar}
          onPointerCancel={soltar}
          onPointerDown={() => editable && onSeleccionar?.(null)}
        >
          <g ref={grupo} transform="scale(1,-1)">
            {marcas(lim.minX, lim.maxX, paso).map((x) => (
              <line key={`vx${x}`} x1={x} y1={lim.minY} x2={x} y2={lim.maxY} className="stroke-acero-100" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}
            {marcas(lim.minY, lim.maxY, paso).map((y) => (
              <line key={`hy${y}`} x1={lim.minX} y1={y} x2={lim.maxX} y2={y} className="stroke-acero-100" strokeWidth={1} vectorEffect="non-scaling-stroke" />
            ))}

            <polygon points={puntos(terreno)} className="fill-acero-50 stroke-acero-500" strokeWidth={2} vectorEffect="non-scaling-stroke" />

            {caminos.map((c, i) =>
              caminosGuia?.[i] ? (
                <polygon key={`c${i}`} points={puntos(c)} data-guia="si" className="fill-sky-200/70 stroke-sky-600" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
              ) : (
                <polygon key={`c${i}`} points={puntos(c)} className="fill-acero-300/70 stroke-acero-500" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              ),
            )}

            <g opacity={desactualizado ? 0.35 : 1}>
              {bloques.map((b) => (
                <polygon
                  key={b.clave}
                  points={puntos(b.vertices)}
                  className={[clase(b), editable ? "cursor-move" : ""].join(" ")}
                  strokeWidth={b.clave === seleccionado ? 3 : 1}
                  vectorEffect="non-scaling-stroke"
                  data-testid={editable ? `bloque-${b.clave}` : undefined}
                  onPointerDown={(e) => alPresionarBloque(e, b.clave)}
                >
                  <title>
                    {`Bloque ${b.tipo} · ${b.paneles_largo} × ${b.paneles_ancho} = ${b.paneles_largo * b.paneles_ancho} paneles`}
                    {porInversor ? ` · Inversor ${(b.inversor ?? 0) + 1}` : ""}
                    {b.problema ? ` · ${b.problema}` : b.en_proporcion ? " · compacto" : " · no compacto"}
                  </title>
                </polygon>
              ))}
              {/* Paneles dentro de cada bloque */}
              {bloques.map((b) => (
                <path
                  key={`d${b.clave}`}
                  d={divisionesPaneles(b)}
                  data-testid="paneles-bloque"
                  fill="none"
                  className="pointer-events-none stroke-white/70"
                  strokeWidth={0.6}
                  vectorEffect="non-scaling-stroke"
                />
              ))}
              {/* No compacto: borde ámbar punteado encima del bloque */}
              {bloques
                .filter((b) => !b.en_proporcion && !b.problema)
                .map((b) => (
                  <polygon key={`p${b.clave}`} points={puntos(b.vertices)} fill="none" className="pointer-events-none stroke-amber-400" strokeWidth={2.5} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />
                ))}
              {/* Inversores en su pasillo */}
              {cajasInversor.map((c) => {
                const color = colorInversor(c.inversor);
                return (
                  <polygon
                    key={`i${c.inversor}`}
                    points={puntos(c.vertices)}
                    data-testid="inversor-en-pasillo"
                    data-inversor={c.inversor}
                    className={[
                      inversoresConProblema?.has(c.inversor) ? "fill-red-500/70 stroke-red-800" : `${color.relleno} stroke-acero-900`,
                      editable ? "cursor-move" : "pointer-events-none",
                    ].join(" ")}
                    strokeWidth={1.5}
                    vectorEffect="non-scaling-stroke"
                    onPointerDown={(e) => alPresionarInversor(e, c.inversor, c.centro)}
                  >
                    <title>{`Inversor ${c.inversor + 1}`}</title>
                  </polygon>
                );
              })}
              {/* Contorno del bloque elegido, encima de todo */}
              {editable &&
                bloques
                  .filter((b) => b.clave === seleccionado)
                  .map((b) => (
                    <polygon key={`s${b.clave}`} points={puntos(b.vertices)} fill="none" className="pointer-events-none stroke-solar-500" strokeWidth={3} vectorEffect="non-scaling-stroke" />
                  ))}
            </g>
          </g>

          {/* Letras de tipo: fuera del grupo volteado para que no salgan en espejo */}
          <g fontSize={fuente * 0.8} textAnchor="middle" dominantBaseline="central" className="pointer-events-none font-semibold">
            {bloques.map((b) => {
              if (ladoMenor(b.vertices) < fuente) return null;
              const [x, y] = centro(b.vertices);
              return (
                <text key={`t${b.clave}`} x={x} y={-y} className="fill-white">
                  {b.tipo}
                </text>
              );
            })}
          </g>
        </svg>

        {/* Rosa del norte */}
        <div className="pointer-events-none absolute right-3 top-3 flex flex-col items-center rounded-md bg-superficie/90 px-2 py-1.5 shadow-sm">
          <svg viewBox="-12 -12 24 24" className="h-8 w-8" style={{ transform: `rotate(${orientacionNorte ?? 0}deg)` }} aria-hidden="true">
            <polygon points="0,-11 5,6 0,2 -5,6" className={orientacionNorte == null ? "fill-acero-500" : "fill-red-600"} />
          </svg>
          <span className="text-[10px] font-semibold text-acero-600">N{orientacionNorte == null ? "?" : ""}</span>
        </div>

      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-acero-100 px-3 py-2 text-xs text-acero-600">
        {porInversor ? (
          <LeyendaInversores inversores={inversores ?? []} />
        ) : (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm bg-sky-600" /> Bloque
          </span>
        )}
        {cajasInversor.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-2 rounded-sm border border-acero-900 bg-acero-400" /> Inversor
          </span>
        )}
        {bloques.some((b) => !b.en_proporcion) && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border-2 border-dashed border-amber-400" /> No compacto
          </span>
        )}
        {caminos.length > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm bg-acero-300" /> {caminosGuia?.some(Boolean) ? "Camino de acceso" : "Camino"}
          </span>
        )}
        {caminosGuia?.some(Boolean) && (
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-3 w-3 rounded-sm border border-dashed border-sky-600 bg-sky-200" /> Camino interno o de mantenimiento
          </span>
        )}
      </div>
    </div>
  );
}
