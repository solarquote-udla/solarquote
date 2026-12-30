/**
 * Línea de tiempo de la propuesta (RF-16).
 *
 * Las cuatro etapas en orden (cotizada, despachada, recibida, instalada),
 * con la fecha y el responsable de las que ya se alcanzaron. Cada etapa
 * lleva una franja arriba: verde si ya pasó, naranja la siguiente. En una
 * cancelada no hay etapa siguiente.
 */

import { ETIQUETAS_ESTADO_COTIZACION, type EventoEstado } from "@/types/api";
import { fechaHora } from "@/utils/fechas";

export function LineaTiempoPropuesta({ eventos, cancelada = false }: { eventos: EventoEstado[]; cancelada?: boolean }) {
  const siguiente = eventos.findIndex((e) => !e.alcanzado);
  return (
    <ol className="grid grid-cols-4 gap-1" aria-label="Estado de la propuesta">
      {eventos.map((evento, i) => {
        const esSiguiente = !cancelada && i === siguiente;
        return (
          <li key={evento.estado} className="flex flex-col">
            <span
              aria-hidden="true"
              className={`h-1 ${evento.alcanzado ? "bg-green-600" : esSiguiente ? "bg-solar-500" : "bg-acero-200"}`}
            />
            <span
              className={`mt-2 flex items-center gap-1.5 text-sm font-medium ${evento.alcanzado ? "text-acero-900" : "text-acero-500"}`}
            >
              <span className="font-mono text-xs text-acero-400">{i + 1}</span>
              {ETIQUETAS_ESTADO_COTIZACION[evento.estado]}
              {evento.alcanzado && (
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  className="h-3.5 w-3.5 text-green-800"
                >
                  <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </span>
            <span className="text-xs text-acero-500">
              {evento.alcanzado ? fechaHora(evento.fecha) : esSiguiente ? "siguiente" : cancelada ? "" : "pendiente"}
            </span>
            {evento.responsable && <span className="text-xs text-acero-400">{evento.responsable}</span>}
          </li>
        );
      })}
    </ol>
  );
}
