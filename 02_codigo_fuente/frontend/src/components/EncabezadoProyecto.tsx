/**
 * Encabezado común de los pasos del asistente "Generar layout solar":
 * miga de pan (Generación > Generar layout solar > Paso N), barra de pasos
 * y la línea del proyecto (nombre, estado y cliente).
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
    <>
      <nav className="text-sm text-acero-500">
        <span>Generación</span>
        <span className="mx-2">/</span>
        <span>Generar layout solar</span>
        <span className="mx-2">/</span>
        <span className="text-acero-700">
          Paso {paso} — {datosPaso.etiqueta}
        </span>
      </nav>

      <div className="mt-3 border-b border-acero-200 pb-4">
        <PasosAsistente actual={paso} proyectoId={proyecto?.id ?? null} />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-xl font-bold text-acero-900">{proyecto ? proyecto.nombre : "Proyecto nuevo"}</h1>
        {proyecto && <EstadoProyectoBadge estado={proyecto.estado} />}
      </div>

      {proyecto && <p className="mt-1 text-sm text-acero-500">{proyecto.cliente.nombre}</p>}
    </>
  );
}
