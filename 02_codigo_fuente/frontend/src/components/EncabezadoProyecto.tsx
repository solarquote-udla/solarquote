/**
 * Encabezado común de los pasos del asistente "Generar layout solar":
 * miga de pan, la línea del proyecto (nombre, estado y cliente) y las
 * pestañas de los pasos pegadas a la línea inferior.
 *
 * Revisión del 5 de diciembre: sin "Editar datos" ni coordenadas. Los datos
 * del proyecto y su ubicación se cambian en el Paso 1.
 */

import { EstadoProyectoBadge } from "@/components/EstadoProyectoBadge";
import { PASOS, type NumeroPaso } from "@/components/asistente";
import { PasosAsistente } from "@/components/PasosAsistente";
import type { Proyecto } from "@/types/api";

interface Props {
  paso: NumeroPaso;
  /** null en el Paso 1 de un proyecto nuevo */
  proyecto: Proyecto | null;
}

export function EncabezadoProyecto({ paso, proyecto }: Props) {
  const datosPaso = PASOS[paso - 1];

  return (
    <div className="border-b border-acero-200">
      <nav className="text-xs text-acero-500">
        <span>Generar layout solar</span>
        <span className="mx-1.5">/</span>
        <span className="text-acero-700">
          Paso {paso}: {datosPaso.etiqueta}
        </span>
      </nav>

      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-lg font-semibold text-acero-900">{proyecto ? proyecto.nombre : "Proyecto nuevo"}</h1>
        {proyecto && <EstadoProyectoBadge estado={proyecto.estado} />}
        {proyecto && <span className="text-sm text-acero-500">{proyecto.cliente.nombre}</span>}
      </div>

      <div className="mt-2">
        <PasosAsistente actual={paso} proyectoId={proyecto?.id ?? null} />
      </div>
    </div>
  );
}
