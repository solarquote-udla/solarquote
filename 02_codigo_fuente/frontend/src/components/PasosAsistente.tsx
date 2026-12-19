/**
 * Pestañas de los pasos del asistente (1 Terreno, 2 Panel + Inversor,
 * 3 Layout). El actual lleva la línea naranja, los anteriores un visto;
 * con un proyecto creado, cualquier paso se puede abrir.
 */

import { Link } from "react-router-dom";

import { PASOS, rutaPaso, type NumeroPaso } from "@/components/asistente";

interface Props {
  actual: NumeroPaso;
  /** null mientras el proyecto no existe (Paso 1 de un proyecto nuevo) */
  proyectoId: number | null;
}

/** Cambiar de paso con cambios sin guardar lo intercepta la página (useCambiosSinGuardar). */
export function PasosAsistente({ actual, proyectoId }: Props) {
  return (
    <ol className="-mb-px flex flex-wrap" aria-label="Pasos del asistente">
      {PASOS.map((paso) => {
        const hecho = paso.numero < actual;
        const esActual = paso.numero === actual;
        const clase = [
          "flex items-center gap-2 border-b-2 px-4 py-2 text-sm transition",
          esActual
            ? "border-solar-500 font-semibold text-acero-900"
            : hecho
              ? "border-transparent text-acero-700"
              : "border-transparent text-acero-500",
          proyectoId !== null && !esActual ? "hover:border-acero-300 hover:text-acero-900" : "",
        ].join(" ");
        const contenido = (
          <>
            <span className="font-mono text-xs text-acero-400" aria-hidden>
              {paso.numero}
            </span>
            {paso.etiqueta}
            {hecho && (
              <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-green-800" fill="none" stroke="currentColor" strokeWidth={2.5} aria-label="hecho">
                <path d="M3.5 8.5l3 3 6-7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </>
        );

        return (
          <li key={paso.numero} aria-current={esActual ? "step" : undefined}>
            {proyectoId !== null && !esActual ? (
              <Link to={rutaPaso(proyectoId, paso.numero)} className={clase}>
                {contenido}
              </Link>
            ) : (
              <span className={clase}>{contenido}</span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
