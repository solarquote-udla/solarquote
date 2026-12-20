import { ESTILO_ETIQUETA_ESTADO } from "@/components/estadosCotizacion";
import { ETIQUETAS_ESTADO_COTIZACION, type EstadoCotizacion } from "@/types/api";

export function EstadoCotizacionBadge({ estado }: { estado: EstadoCotizacion }) {
  return (
    <span className={`inline-block rounded-sm px-1.5 py-px text-xs font-medium ${ESTILO_ETIQUETA_ESTADO[estado]}`}>
      {ETIQUETAS_ESTADO_COTIZACION[estado]}
    </span>
  );
}
