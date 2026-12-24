/**
 * Llamadas a los endpoints del layout solar (RF-03).
 */

import axios from "axios";

import { api } from "@/services/api";
import type { ConfirmarLayout, CotizacionEmitida, Layout, LayoutGenerar } from "@/types/api";

const ruta = (proyectoId: number) => `/api/proyectos/${proyectoId}/layout`;

/** El último layout generado, o `null` si todavía no hay ninguno. */
export async function obtenerLayout(proyectoId: number): Promise<Layout | null> {
  try {
    const { data } = await api.get<Layout>(ruta(proyectoId));
    return data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * Genera un layout nuevo y reemplaza el anterior.
 *
 * Devuelve 409 si faltan terreno o equipo, y 422 si no entra ningún
 * bloque; en ambos casos `mensajeDeError` muestra el texto del backend.
 */
export async function generarLayout(proyectoId: number, datos: LayoutGenerar): Promise<Layout> {
  const { data } = await api.post<Layout>(ruta(proyectoId), datos);
  return data;
}

/**
 * Guarda los bloques movidos o quitados a mano (pedido de Santi del 17 de
 * diciembre). Se mandan todos los que quedan, con su esquina suroeste, su
 * A y su inversor; los que no vienen se eliminan. 422 si alguno se sale
 * del terreno, pisa un camino o se superpone con otro; 409 si el layout
 * quedó desactualizado.
 */
export async function guardarBloques(
  proyectoId: number,
  bloques: { origen: [number, number]; paneles_ancho: number; inversor: number }[],
  /** Inversores colocados a mano. Sin esto, se conservan los que había */
  inversores?: { inversor: number; centro: [number, number] }[],
): Promise<Layout> {
  const { data } = await api.put<Layout>(`${ruta(proyectoId)}/bloques`, inversores ? { bloques, inversores } : { bloques });
  return data;
}

/**
 * "Confirmar y generar cotización" (RF-05): confirma el diseño y emite la
 * cotización con los bloques del layout. 409 si ya se cotizó, si el
 * layout quedó desactualizado o si hay bloques fuera de proporción sin
 * aceptar; 422 si falta un precio.
 */
export async function confirmarYCotizar(proyectoId: number, datos: ConfirmarLayout): Promise<CotizacionEmitida> {
  const { data } = await api.post<CotizacionEmitida>(`${ruta(proyectoId)}/cotizacion`, datos);
  return data;
}
