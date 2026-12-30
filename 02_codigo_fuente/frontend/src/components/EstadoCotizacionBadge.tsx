import { ESTILO_ETIQUETA_CANCELADO, ESTILO_ETIQUETA_ESTADO } from "@/components/estadosCotizacion";
import { ETIQUETAS_ESTADO_COTIZACION, type EstadoCotizacion } from "@/types/api";

interface Props {
  estado: EstadoCotizacion;
  cancelada?: boolean;
}

export function EstadoCotizacionBadge({ estado, cancelada = false }: Props) {
  return (
    <span
      className={`inline-block rounded-sm px-1.5 py-px text-xs font-medium ${cancelada ? ESTILO_ETIQUETA_CANCELADO : ESTILO_ETIQUETA_ESTADO[estado]}`}
    >
      {cancelada ? "Cancelada" : ETIQUETAS_ESTADO_COTIZACION[estado]}
    </span>
  );
}
