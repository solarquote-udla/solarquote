import type { CotizacionDetalle } from "@/types/api";

/** Nombre del archivo, igual al que arma el backend (`app/services/documentos.py`). */
export function nombreArchivoProforma(cotizacion: CotizacionDetalle, extension: "pdf" | "xlsx"): string {
  const base = cotizacion.numero_proforma ?? `cotizacion-${cotizacion.id}`;
  return `Proforma ${base}.${extension}`;
}

/**
 * Número en formato internacional para `wa.me`, solo dígitos. La misma
 * regla que `telefono_whatsapp` del backend (services/enlace_proforma.py):
 * - empieza en 0 (como se escriben en Ecuador): se cambia el 0 por 593;
 * - 9 dígitos que empiezan en 9 (celular de Ecuador sin el 0): se antepone 593;
 * - 11 dígitos o más: ya trae el código de país y se deja tal cual.
 * Cualquier otro (por ejemplo, un fijo de 7 dígitos) no se puede saber de
 * qué país es: `null`, y WhatsApp pide elegir el chat.
 */
export function telefonoWhatsapp(telefono: string | null): string | null {
  const digitos = (telefono ?? "").replace(/\D/g, "");
  if (digitos.startsWith("0")) return `593${digitos.slice(1)}`;
  if (digitos.length === 9 && digitos.startsWith("9")) return `593${digitos}`;
  if (digitos.length >= 11) return digitos;
  return null;
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Error del correo escrito para enviar la proforma, o null si sirve. */
export function errorCorreo(valor: string): string | null {
  if (!valor.trim()) return "Escribe el correo al que va la proforma.";
  if (!CORREO.test(valor.trim())) return "Revisa el correo: falta la @ o el dominio.";
  return null;
}
