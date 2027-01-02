import { ESTILO_ETIQUETA_CANCELADO } from "@/components/estadosCotizacion";
import { ETIQUETAS_ESTADO_PROYECTO, EstadoProyecto } from "@/types/api";

const ESTILOS: Record<EstadoProyecto, string> = {
  [EstadoProyecto.BORRADOR]: "bg-acero-100 text-acero-600",
  [EstadoProyecto.EN_DISENO]: "bg-sky-100 text-sky-800",
  [EstadoProyecto.DISENADO]: "bg-solar-100 text-solar-800",
  [EstadoProyecto.COTIZADO]: "bg-green-100 text-green-800",
};

export function EstadoProyectoBadge({ estado, cancelado = false }: { estado: EstadoProyecto; cancelado?: boolean }) {
  return (
    <span
      className={`inline-block rounded-sm px-1.5 py-px text-xs font-medium ${cancelado ? ESTILO_ETIQUETA_CANCELADO : ESTILOS[estado]}`}
    >
      {cancelado ? "Cancelado" : ETIQUETAS_ESTADO_PROYECTO[estado]}
    </span>
  );
}
