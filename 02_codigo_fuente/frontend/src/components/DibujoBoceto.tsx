/**
 * Los bloques de un plano de AutoCAD, dibujados como están en el plano
 * (revisión del 16 de diciembre: el navegador no muestra un DXF y en la
 * confirmación no se veía nada). Cada bloque lleva la letra de su tipo y
 * el color de compacto o no compacto, igual que la tabla.
 */
import type { BloqueDibujado } from "@/types/api";
import { enProporcion, proporcion } from "@/utils/bocetos";

interface Props {
  dibujo: BloqueDibujado[];
  tolerancia: number;
}

export function DibujoBoceto({ dibujo, tolerancia }: Props) {
  const xs = dibujo.flatMap((b) => b.vertices.map(([x]) => x));
  const ys = dibujo.flatMap((b) => b.vertices.map(([, y]) => y));
  const minX = Math.min(...xs);
  const maxY = Math.max(...ys);
  const ancho = Math.max(Math.max(...xs) - minX, 1);
  const alto = Math.max(maxY - Math.min(...ys), 1);
  const margen = Math.max(ancho, alto) * 0.02;
  // El plano tiene la Y hacia arriba; el SVG, hacia abajo
  const redondear = (v: number) => Math.round(v * 100) / 100;
  const punto = ([x, y]: [number, number]) => [redondear(x - minX), redondear(maxY - y)] as const;
  // Una letra más chica que esto no se lee: en planos con muchos bloques solo quedan los colores
  const letraMinima = Math.max(ancho, alto) / 120;

  return (
    <figure className="m-0">
      <svg
        role="img"
        aria-label={`Bloques encontrados en el plano: ${dibujo.length}`}
        viewBox={`${-margen} ${-margen} ${ancho + 2 * margen} ${alto + 2 * margen}`}
        className="max-h-[32rem] w-full rounded-md border border-acero-200 bg-acero-50"
      >
        {dibujo.map((b, i) => {
          const esquinas = b.vertices.map(punto);
          const compacto = enProporcion(proporcion(b.paneles_largo, b.paneles_ancho), tolerancia);
          const cx = esquinas.reduce((s, [x]) => s + x, 0) / 4;
          const cy = esquinas.reduce((s, [, y]) => s + y, 0) / 4;
          const lado = Math.min(
            Math.hypot(esquinas[1][0] - esquinas[0][0], esquinas[1][1] - esquinas[0][1]),
            Math.hypot(esquinas[2][0] - esquinas[1][0], esquinas[2][1] - esquinas[1][1]),
          );
          const letra = lado * 0.5;
          return (
            <g key={i} data-tipo={b.tipo}>
              <polygon
                points={esquinas.map(([x, y]) => `${x},${y}`).join(" ")}
                className={compacto ? "fill-green-100 stroke-green-800" : "fill-amber-100 stroke-amber-900"}
                strokeWidth={1}
                vectorEffect="non-scaling-stroke"
              >
                <title>
                  Tipo {b.tipo}: L {b.paneles_largo} × A {b.paneles_ancho} · {compacto ? "compacto" : "no compacto"}
                </title>
              </polygon>
              {letra >= letraMinima && (
                <text
                  x={cx}
                  y={cy}
                  fontSize={letra}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="pointer-events-none fill-acero-900 font-semibold"
                >
                  {b.tipo}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 text-xs text-acero-500">
        Los {dibujo.length} bloques como están en el plano, con la letra del tipo con que se leyeron. Verde: compacto. Ámbar: no compacto.
      </figcaption>
    </figure>
  );
}
