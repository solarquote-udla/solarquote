/**
 * Dónde dibujar cada inversor en el plano del Paso 3.
 *
 * En las plantas de HEXtructure los inversores van uno detrás de otro en
 * el pasillo ancho que se deja cada tantas columnas de bloques (fotos de
 * plantas armadas, 22 de diciembre). Aquí se buscan esos pasillos en el
 * layout y cada inversor se ubica en el pasillo más cercano a sus bloques,
 * repartidos a lo largo. Solo es un dibujo: no cambia el cálculo.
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
 * pasillo de inversores en el layout no hay dónde ponerlos y la lista sale
 * vacía.
 */
export function inversoresEnPasillos(
  bloques: BloqueConInversor[],
  separacionColumnas: number,
  /** Largo mínimo de la cajita, para que se vea en plantas grandes */
  largoMinimo = 0,
): InversorEnPasillo[] {
  if (bloques.length === 0) return [];
  // Marco de los bloques: el lado sur (esquina SO → SE) sobre el eje X
  const [se, , , so] = bloques[0].vertices;
  const angulo = Math.atan2(se[1] - so[1], se[0] - so[0]);
  const cos = Math.cos(angulo);
  const sin = Math.sin(angulo);
  const aLocal = ([x, y]: Punto): Punto => [x * cos + y * sin, -x * sin + y * cos];
  const aPlano = ([x, y]: Punto): Punto => [x * cos - y * sin, x * sin + y * cos];

  const locales = bloques.map((b) => b.vertices.map(aLocal));
  const columnas = new Map<number, Columna>();
  for (const vertices of locales) {
    const xs = vertices.map(([x]) => x);
    const ys = vertices.map(([, y]) => y);
    const clave = Math.round(Math.min(...xs) * 10) / 10;
    const c = columnas.get(clave);
    const caja = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    columnas.set(
      clave,
      c ? { x0: Math.min(c.x0, caja.x0), x1: Math.max(c.x1, caja.x1), y0: Math.min(c.y0, caja.y0), y1: Math.max(c.y1, caja.y1) } : caja,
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
  if (pasillos.length === 0) return [];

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

  // Cada inversor al pasillo más cercano a sus bloques
  const porPasillo = pasillos.map(() => [] as { inversor: number; y: number }[]);
  for (const [inversor, c] of centros) {
    const x = c.x / c.n;
    let mejor = 0;
    pasillos.forEach((p, j) => {
      if (Math.abs(p.x - x) < Math.abs(pasillos[mejor].x - x)) mejor = j;
    });
    porPasillo[mejor].push({ inversor, y: c.y / c.n });
  }

  const resultado: InversorEnPasillo[] = [];
  pasillos.forEach((p, j) => {
    // Uno detrás de otro a lo largo del pasillo, en el orden de sus bloques
    const lista = porPasillo[j].sort((a, b) => a.y - b.y);
    const largo = Math.max(LARGO_CAJA_M, largoMinimo);
    const ancho = Math.min(Math.max(ANCHO_CAJA_M, largo * 0.6), p.ancho * 0.6);
    lista.forEach(({ inversor }, k) => {
      const y = p.y0 + ((k + 0.5) * (p.y1 - p.y0)) / lista.length;
      const esquinas: Punto[] = [
        [p.x + ancho / 2, y - largo / 2],
        [p.x + ancho / 2, y + largo / 2],
        [p.x - ancho / 2, y + largo / 2],
        [p.x - ancho / 2, y - largo / 2],
      ];
      resultado.push({ inversor, vertices: esquinas.map(aPlano), centro: aPlano([p.x, y]) });
    });
  });
  return resultado.sort((a, b) => a.inversor - b.inversor);
}
