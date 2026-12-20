/**
 * Barras (verticales u horizontales) sin librería externa (RF-13).
 *
 * Decisión con Joseph: a mano en vez de una librería de charts. Menos
 * peso en el bundle y los colores salen de las clases de Tailwind, así
 * que no hay que pelear con el tema oscuro.
 *
 * Las barras son elementos HTML con alto o ancho en %, no un <svg> con
 * viewBox fijo: el texto queda siempre a 12 px reales, sin achicarse en
 * las tarjetas angostas del Dashboard (revisión del 20 de diciembre).
 *
 * Accesible: el contenedor es una figura con aria-label; lo que se ve
 * queda oculto para el lector de pantalla y en su lugar va una lista con
 * cada etiqueta y su valor. Cada barra conserva su tooltip (title).
 */

export interface BarraDato {
  etiqueta: string;
  valor: number;
}

interface GraficoBarrasProps {
  datos: BarraDato[];
  /** Descripción completa para aria-label, ej. "Cotizaciones por periodo" */
  descripcion: string;
  orientacion?: "vertical" | "horizontal";
  /** Formatea el valor de cada barra (ej. moneda); por defecto, el número tal cual */
  formatoValor?: (valor: number) => string;
  /** Alto del área de barras en px (solo vertical) */
  alto?: number;
  /** "acento" (naranja) para la serie principal; "neutro" para las demás */
  tono?: "acento" | "neutro";
}

const ALTO_VERTICAL = 180;
/**
 * Con más columnas que esto, en una tarjeta angosta las etiquetas de mes
 * (la más larga es "sept 26") salían pegadas. Se muestra una de cada dos,
 * contando desde la más reciente, y en tarjetas anchas vuelven todas.
 */
const COLUMNAS_SIN_SALTO = 8;

const RELLENO = { acento: "bg-solar-500", neutro: "bg-acero-400" } as const;

export function GraficoBarras({
  datos,
  descripcion,
  orientacion = "vertical",
  formatoValor = (valor) => String(valor),
  alto = ALTO_VERTICAL,
  tono = "acento",
}: GraficoBarrasProps) {
  if (datos.length === 0) {
    return <p className="text-sm text-acero-500">Sin datos para este rango.</p>;
  }

  const maximo = Math.max(1, ...datos.map((d) => d.valor));
  const porcentaje = (valor: number) => `${(valor / maximo) * 100}%`;

  const listaLectores = (
    <ul className="sr-only">
      {datos.map((d, i) => (
        <li key={i}>{`${d.etiqueta}: ${formatoValor(d.valor)}`}</li>
      ))}
    </ul>
  );

  if (orientacion === "horizontal") {
    return (
      <figure aria-label={descripcion} className="m-0">
        <div aria-hidden="true" className="grid grid-cols-[minmax(0,11rem)_1fr_auto] items-center gap-x-3 gap-y-1.5">
          {datos.map((d, i) => (
            <div key={i} className="contents" title={`${d.etiqueta}: ${formatoValor(d.valor)}`}>
              <span className="truncate text-xs text-acero-600" data-barra-etiqueta>
                {d.etiqueta}
              </span>
              <span className="h-2.5 rounded-sm bg-acero-100">
                <span className={`block h-full rounded-sm ${RELLENO[tono]}`} style={{ width: porcentaje(d.valor) }} />
              </span>
              <span className="text-right text-xs tabular-nums text-acero-800">{formatoValor(d.valor)}</span>
            </div>
          ))}
        </div>
        {listaLectores}
      </figure>
    );
  }

  const conSalto = datos.length > COLUMNAS_SIN_SALTO;

  return (
    <figure aria-label={descripcion} className="@container m-0">
      <div aria-hidden="true">
        <div className="flex gap-1.5 border-b border-acero-300 pt-5" style={{ height: alto }}>
          {datos.map((d, i) => (
            <div key={i} className="relative h-full min-w-0 flex-1" title={`${d.etiqueta}: ${formatoValor(d.valor)}`}>
              <span
                className={`absolute inset-x-0 bottom-0 mx-auto block max-w-12 rounded-t-sm ${RELLENO[tono]}`}
                style={{ height: porcentaje(d.valor) }}
              />
              <span
                className="absolute inset-x-0 mb-1 text-center text-xs tabular-nums text-acero-700"
                style={{ bottom: porcentaje(d.valor) }}
              >
                {formatoValor(d.valor)}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-1.5">
          {datos.map((d, i) => {
            const saltada = conSalto && (datos.length - 1 - i) % 2 === 1;
            return (
              <span
                key={i}
                data-barra-etiqueta={saltada ? "alterna" : ""}
                className={`min-w-0 flex-1 truncate text-center text-xs text-acero-500 ${saltada ? "invisible @xl:visible" : ""}`}
              >
                {d.etiqueta}
              </span>
            );
          })}
        </div>
      </div>
      {listaLectores}
    </figure>
  );
}
