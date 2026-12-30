/**
 * Colores de cada estado de la cotización, compartidos por la etiqueta de
 * estado y por la distribución del Dashboard. Vive aparte porque Fast
 * Refresh exige que un archivo de componentes exporte solo componentes.
 */
import { EstadoCotizacion } from "@/types/api";

/** Fondo y texto de la etiqueta de estado */
export const ESTILO_ETIQUETA_ESTADO: Record<EstadoCotizacion, string> = {
  [EstadoCotizacion.COTIZADA]: "bg-sky-100 text-sky-800",
  [EstadoCotizacion.DESPACHADA]: "bg-amber-100 text-amber-900",
  [EstadoCotizacion.RECIBIDA]: "bg-solar-100 text-solar-800",
  [EstadoCotizacion.INSTALADA]: "bg-green-100 text-green-800",
};

/** Etiqueta de una cotización o un proyecto cancelado, sin importar la etapa */
export const ESTILO_ETIQUETA_CANCELADO = "bg-red-50 text-red-700";

/**
 * Relleno del mismo color en una barra. Es el tono del texto de la
 * etiqueta, que contrasta con el fondo en los dos temas. Recibida usa
 * solar-500 y no solar-800: este último casi no se distingue del ámbar de
 * Despachada cuando las dos barras van juntas.
 */
export const RELLENO_ESTADO: Record<EstadoCotizacion, string> = {
  [EstadoCotizacion.COTIZADA]: "bg-sky-800",
  [EstadoCotizacion.DESPACHADA]: "bg-amber-900",
  [EstadoCotizacion.RECIBIDA]: "bg-solar-500",
  [EstadoCotizacion.INSTALADA]: "bg-green-800",
};
