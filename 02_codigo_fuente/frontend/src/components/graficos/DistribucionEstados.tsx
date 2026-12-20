/**
 * Distribución de las cotizaciones por estado (RF-13): una barra al 100 %
 * con los colores de la etiqueta de estado y, debajo, cada estado con su
 * nombre, cantidad y porcentaje, para que no dependa solo del color
 * (revisión del 20 de diciembre).
 */
import { RELLENO_ESTADO } from "@/components/estadosCotizacion";
import { ETIQUETAS_ESTADO_COTIZACION, type CotizacionesPorEstado } from "@/types/api";

const formatoPorcentaje = new Intl.NumberFormat("es-EC", { style: "percent", maximumFractionDigits: 0 });

interface Props {
  datos: CotizacionesPorEstado[];
  descripcion: string;
}

export function DistribucionEstados({ datos, descripcion }: Props) {
  const total = datos.reduce((suma, d) => suma + d.cantidad, 0);

  if (total === 0) {
    return <p className="text-sm text-acero-500">Sin datos para este rango.</p>;
  }

  return (
    <figure aria-label={descripcion} className="m-0">
      <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-sm">
        {datos
          .filter((d) => d.cantidad > 0)
          .map((d) => (
            <span
              key={d.estado}
              className={RELLENO_ESTADO[d.estado]}
              style={{ width: `${(d.cantidad / total) * 100}%` }}
              title={`${ETIQUETAS_ESTADO_COTIZACION[d.estado]}: ${d.cantidad}`}
            />
          ))}
      </div>

      <dl className="mt-4 divide-y divide-acero-100 text-sm">
        {datos.map((d) => (
          <div key={d.estado} className="flex items-center gap-2 py-1.5">
            <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-sm ${RELLENO_ESTADO[d.estado]}`} />
            <dt className="flex-1 text-acero-700">{ETIQUETAS_ESTADO_COTIZACION[d.estado]}</dt>
            <dd className="tabular-nums text-acero-900">{d.cantidad}</dd>
            <dd className="w-12 text-right text-xs tabular-nums text-acero-500">
              {formatoPorcentaje.format(d.cantidad / total)}
            </dd>
          </div>
        ))}
      </dl>
    </figure>
  );
}
