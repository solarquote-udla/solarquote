/**
 * Llamadas al historial de cotizaciones (RF-10).
 */

import { api } from "@/services/api";
import type { CondicionesProforma, CotizacionDetalle, CotizacionesPagina, EnlaceWhatsapp, EstadoCotizacion } from "@/types/api";

/** Las canceladas se filtran aparte: no salen en la etapa a la que llegaron */
export type FiltroEstado = EstadoCotizacion | "cancelada" | "";

export interface FiltrosHistorial {
  buscar?: string;
  estado?: FiltroEstado;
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

/** Proforma en PDF, la misma que se envía al cliente (RF-07). */
export async function obtenerProformaPdf(cotizacionId: number): Promise<Blob> {
  const { data } = await api.get<Blob>(`/api/cotizaciones/${cotizacionId}/proforma.pdf`, { responseType: "blob" });
  return data;
}

/** Proforma en Excel, editable, con las mismas cantidades que el PDF (RF-07). */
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

/**
 * Envía la proforma en PDF por correo desde el servidor y la marca como
 * enviada; sirve también para reenviarla. Sin `destinatario`, va al correo
 * del cliente.
 */
export async function enviarProformaPorCorreo(cotizacionId: number, destinatario?: string): Promise<CotizacionDetalle> {
  const { data } = await api.post<CotizacionDetalle>(
    `/api/cotizaciones/${cotizacionId}/enviar-correo`,
    destinatario ? { destinatario } : {},
  );
  return data;
}

/**
 * Enlace privado de descarga del PDF, el mensaje y el enlace de wa.me para
 * abrir WhatsApp. También la marca como enviada.
 */
export async function prepararEnvioWhatsapp(cotizacionId: number): Promise<EnlaceWhatsapp> {
  const { data } = await api.post<EnlaceWhatsapp>(`/api/cotizaciones/${cotizacionId}/enlace-whatsapp`);
  return data;
}

/** La cancela sin borrarla del historial. 409 si ya está instalada. */
export async function cancelarCotizacion(cotizacionId: number): Promise<CotizacionDetalle> {
  const { data } = await api.post<CotizacionDetalle>(`/api/cotizaciones/${cotizacionId}/cancelar`);
  return data;
}
