/**
 * Llamadas a los endpoints de proyectos.
 */

import { api } from "@/services/api";
import type { Proyecto, ProyectoActualizar, ProyectoCrear } from "@/types/api";

export async function listarProyectos(): Promise<Proyecto[]> {
  const { data } = await api.get<Proyecto[]>("/api/proyectos");
  return data;
}

export async function obtenerProyecto(proyectoId: number): Promise<Proyecto> {
  const { data } = await api.get<Proyecto>(`/api/proyectos/${proyectoId}`);
  return data;
}

export async function crearProyecto(datos: ProyectoCrear): Promise<Proyecto> {
  const { data } = await api.post<Proyecto>("/api/proyectos", datos);
  return data;
}

export async function actualizarProyecto(
  proyectoId: number,
  datos: ProyectoActualizar,
): Promise<Proyecto> {
  const { data } = await api.patch<Proyecto>(`/api/proyectos/${proyectoId}`, datos);
  return data;
}

/** Borra el proyecto con su diseño y su cotización. 409 si la proforma ya se envió o se despachó. */
export async function eliminarProyecto(proyectoId: number): Promise<void> {
  await api.delete(`/api/proyectos/${proyectoId}`);
}
