/**
 * Llamadas al historial de cotizaciones (RF-10).
 */

import { api } from "@/services/api";
import type { CondicionesProforma, CotizacionDetalle, CotizacionesPagina, EstadoCotizacion } from "@/types/api";

export interface FiltrosHistorial {
  buscar?: string;
  estado?: EstadoCotizacion | "";
  desde?: string;
  hasta?: string;
  pagina?: number;
  porPagina?: number;
}

export async function listarCotizaciones(filtros: FiltrosHistorial = {}): Promise<CotizacionesPagina> {
  const { data } = await api.get<CotizacionesPagina>("/api/cotizaciones", {
    params: {
      buscar: filtros.buscar?.trim() || undefined,
      estado: filtros.estado || undefined,
      desde: filtros.desde || undefined,
      hasta: filtros.hasta || undefined,
      pagina: filtros.pagina,
      por_pagina: filtros.porPagina,
    },
  });
  return data;
}

export async function obtenerCotizacion(cotizacionId: number): Promise<CotizacionDetalle> {
  const { data } = await api.get<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}`);
  return data;
}

/** Proforma en Word, con el detalle de materiales (RF-07). */
export async function obtenerProformaWord(cotizacionId: number): Promise<Blob> {
  const { data } = await api.get<Blob>(`/api/cotizaciones/${cotizacionId}/proforma.docx`, { responseType: "blob" });
  return data;
}

/** Proforma en Excel, con las mismas cantidades que el Word (RF-07). */
export async function obtenerProformaExcel(cotizacionId: number): Promise<Blob> {
  const { data } = await api.get<Blob>(`/api/cotizaciones/${cotizacionId}/proforma.xlsx`, { responseType: "blob" });
  return data;
}

// Corregir una cotización emitida, mientras no se haya enviado
// Cada llamada devuelve el detalle ya recalculado. 409 si ya se envió o se despachó.

/** Edición parcial: lo que no se manda queda como estaba. */
export async function editarCondicionesCotizacion(
  cotizacionId: number,
  datos: Partial<CondicionesProforma>,
): Promise<CotizacionDetalle> {
  const { data } = await api.patch<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}/condiciones`, datos);
  return data;
}

/** Corrige la cantidad de un material ya puesto; la de la fórmula queda en `cantidad_calculada`. */
export async function editarCantidadMaterial(cotizacionId: number, materialId: number, cantidad: number): Promise<CotizacionDetalle> {
  const { data } = await api.patch<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}/materiales/${materialId}`, { cantidad });
  return data;
}

/**
 * Cambia el precio unitario de una línea solo en esta cotización; el
 * catálogo no se toca. Va como texto con dos decimales para no perder
 * centavos en el camino. La logística no pasa por aquí.
 */
export async function editarPrecioMaterial(cotizacionId: number, materialId: number, precioUnitario: number): Promise<CotizacionDetalle> {
  const { data } = await api.patch<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}/materiales/${materialId}/precio`, {
    precio_unitario: precioUnitario.toFixed(2),
  });
  return data;
}

/** Agrega un material del catálogo, a su precio vigente. */
export async function agregarMaterialCotizacion(cotizacionId: number, materialId: number, cantidad: number): Promise<CotizacionDetalle> {
  const { data } = await api.post<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}/materiales`, {
    material_id: materialId,
    cantidad,
  });
  return data;
}

/** Quita un material agregado a mano (los de la fórmula solo se corrigen). */
export async function quitarMaterialCotizacion(cotizacionId: number, materialId: number): Promise<CotizacionDetalle> {
  const { data } = await api.delete<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}/materiales/${materialId}`);
  return data;
}

/** Al enviarla por correo o WhatsApp: de ahí en más ya no se corrige. */
export async function marcarCotizacionEnviada(cotizacionId: number): Promise<CotizacionDetalle> {
  const { data } = await api.post<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}/enviada`);
  return data;
}
