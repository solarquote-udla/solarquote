/**
 * Dónde dibujar cada inversor en el plano del Paso 3.
 *
 * En las plantas de HEXtructure los inversores van uno detrás de otro en
 * el pasillo ancho que se deja cada tantas columnas de bloques (fotos de
 * plantas armadas, 22 de diciembre). Aquí se buscan esos pasillos en el
 * layout y cada inversor se ubica en el pasillo más cercano a sus bloques,
 * repartidos a lo largo.
 *
 * Lenin (23 de diciembre): el inversor va donde quiera el cliente, en el
 * pasillo o todos en un cuarto en una esquina, así que el Gerente lo puede
 * colocar a mano. Los colocados (`fijos`) mandan sobre el pasillo.
 */
import type { Punto } from "@/types/api";

export interface BloqueConInversor {
  vertices: Punto[];
  inversor?: number;
}

export interface InversorEnPasillo {
  /** 0 = Inversor 1 */
  inversor: number;
  vertices: Punto[];
  centro: Punto;
}

export interface InversorFijo {
  inversor: number;
  centro: Punto;
}

interface Opciones {
  /** Largo mínimo de la cajita, para que se vea en plantas grandes */
  largoMinimo?: number;
  /** Inversores colocados a mano: van ahí aunque haya pasillo */
  fijos?: InversorFijo[];
  /**
   * Sin pasillo, ubicar igual a los que no están colocados (al sur de sus
   * bloques), para poder arrastrarlos mientras se editan.
   */
  todos?: boolean;
}

/** Medida de la cajita del inversor en metros: a lo largo y a lo ancho del pasillo */
const LARGO_CAJA_M = 1.2;
const ANCHO_CAJA_M = 0.8;
/** Un hueco entre columnas cuenta como pasillo de inversores si pasa el pasillo normal por esto */
const MARGEN_PASILLO_M = 0.5;

interface Columna {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

interface Pasillo {
  x: number;
  ancho: number;
  y0: number;
  y1: number;
}

/**
 * `separacionColumnas`: el pasillo normal entre columnas, en metros. Sin
 * pasillo de inversores en el layout (o con `Infinity`), solo salen los
 * colocados a mano y, con `todos`, los demás al sur de sus bloques.
 */
export function inversoresEnPasillos(
  bloques: BloqueConInversor[],
  separacionColumnas: number,
  { largoMinimo = 0, fijos = [], todos = false }: Opciones = {},
): InversorEnPasillo[] {
  if (bloques.length === 0) return [];
  // Marco de los bloques: el lado sur (esquina SO → SE) sobre el eje X
  const [se, , , so] = bloques[0].vertices;
  const angulo = Math.atan2(se[1] - so[1], se[0] - so[0]);
  const cos = Math.cos(angulo);
  const sin = Math.sin(angulo);
  const aLocal = ([x, y]: Punto): Punto => [x * cos + y * sin, -x * sin + y * cos];
  const aPlano = ([x, y]: Punto): Punto => [x * cos - y * sin, x * sin + y * cos];

  const largo = Math.max(LARGO_CAJA_M, largoMinimo);
  const caja = (inversor: number, [x, y]: Punto, ancho: number): InversorEnPasillo => {
    const esquinas: Punto[] = [
      [x + ancho / 2, y - largo / 2],
      [x + ancho / 2, y + largo / 2],
      [x - ancho / 2, y + largo / 2],
      [x - ancho / 2, y - largo / 2],
    ];
    return { inversor, vertices: esquinas.map(aPlano), centro: aPlano([x, y]) };
  };
  const anchoLibre = Math.max(ANCHO_CAJA_M, largo * 0.6);

  const locales = bloques.map((b) => b.vertices.map(aLocal));
  const columnas = new Map<number, Columna>();
  for (const vertices of locales) {
    const xs = vertices.map(([x]) => x);
    const ys = vertices.map(([, y]) => y);
    const clave = Math.round(Math.min(...xs) * 10) / 10;
    const c = columnas.get(clave);
    const limites = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    columnas.set(
      clave,
      c
        ? { x0: Math.min(c.x0, limites.x0), x1: Math.max(c.x1, limites.x1), y0: Math.min(c.y0, limites.y0), y1: Math.max(c.y1, limites.y1) }
        : limites,
    );
  }
  const ordenadas = [...columnas.values()].sort((a, b) => a.x0 - b.x0);

  const pasillos: Pasillo[] = [];
  for (let i = 0; i + 1 < ordenadas.length; i++) {
    const a = ordenadas[i];
    const b = ordenadas[i + 1];
    const hueco = b.x0 - a.x1;
    if (hueco > separacionColumnas + MARGEN_PASILLO_M) {
      pasillos.push({ x: (a.x1 + b.x0) / 2, ancho: hueco, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) });
    }
  }

  // Centro de los bloques de cada inversor, en el marco de los bloques
  const centros = new Map<number, { x: number; y: number; n: number }>();
  bloques.forEach((b, i) => {
    const k = b.inversor ?? 0;
    const xs = locales[i].map(([x]) => x);
    const ys = locales[i].map(([, y]) => y);
    const actual = centros.get(k) ?? { x: 0, y: 0, n: 0 };
    centros.set(k, {
      x: actual.x + (Math.min(...xs) + Math.max(...xs)) / 2,
      y: actual.y + (Math.min(...ys) + Math.max(...ys)) / 2,
      n: actual.n + 1,
    });
  });

  // Los lugares se calculan con todos los inversores y después se reemplazan los colocados a mano:
  // así, mover uno no hace saltar al otro del mismo pasillo (revisión de Esteban del #229)
  const colocados = new Map(fijos.map((f) => [f.inversor, f.centro]));
  let resultado: InversorEnPasillo[] = [];
  const libres = [...centros];

  if (pasillos.length > 0) {
    // Cada inversor al pasillo más cercano a sus bloques
    const porPasillo = pasillos.map(() => [] as { inversor: number; y: number }[]);
    for (const [inversor, c] of libres) {
      const x = c.x / c.n;
      let mejor = 0;
      pasillos.forEach((p, j) => {
        if (Math.abs(p.x - x) < Math.abs(pasillos[mejor].x - x)) mejor = j;
      });
      porPasillo[mejor].push({ inversor, y: c.y / c.n });
    }
    pasillos.forEach((p, j) => {
      // Uno detrás de otro a lo largo del pasillo, en el orden de sus bloques
      const lista = porPasillo[j].sort((a, b) => a.y - b.y);
      const ancho = Math.min(anchoLibre, p.ancho * 0.6);
      lista.forEach(({ inversor }, k) => {
        resultado.push(caja(inversor, [p.x, p.y0 + ((k + 0.5) * (p.y1 - p.y0)) / lista.length], ancho));
      });
    });
  } else if (todos) {
    // Sin pasillo: al sur de la planta, bajo sus bloques, para poder arrastrarlos
    const sur = Math.min(...locales.flatMap((v) => v.map(([, y]) => y)));
    for (const [inversor, c] of libres) {
      resultado.push(caja(inversor, [c.x / c.n, sur - largo], anchoLibre));
    }
  }
  resultado = resultado.filter((c) => !colocados.has(c.inversor));
  for (const [inversor, centro] of colocados) resultado.push(caja(inversor, aLocal(centro), anchoLibre));
  return resultado.sort((a, b) => a.inversor - b.inversor);
}
