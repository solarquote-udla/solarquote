import type { CotizacionDetalle } from "@/types/api";

/** Nombre del archivo, igual al que arma el backend (`app/services/documentos.py`). */
export function nombreArchivoProforma(cotizacion: CotizacionDetalle, extension: "docx" | "xlsx"): string {
  const base = cotizacion.numero_proforma ?? `cotizacion-${cotizacion.id}`;
  return `Proforma ${base}.${extension}`;
}

function numeroProforma(cotizacion: CotizacionDetalle): string {
  return cotizacion.numero_proforma ?? `#${cotizacion.id}`;
}

/** Trato de usted, como lo escribe Santi (revisión del 15 de diciembre). */
export function mensajeEnvio(cotizacion: CotizacionDetalle): string {
  return `Estimado/a ${cotizacion.cliente_nombre}: adjunto la proforma ${numeroProforma(cotizacion)} solicitada.`;
}

/**
 * `mailto:` con destinatario, asunto y cuerpo prellenados. El documento no
 * se adjunta solo (los navegadores no lo permiten vía mailto): hay que
 * descargarlo con "Descargar Word/Excel" y adjuntarlo a mano antes de
 * enviar. `null` si el cliente no tiene correo (clientes de antes de que
 * fuera obligatorio).
 */
export function enlaceCorreoProforma(cotizacion: CotizacionDetalle): string | null {
  if (!cotizacion.cliente_email) return null;
  const asunto = `Cotización ${numeroProforma(cotizacion)} - HEXtructure`;
  const parametros = new URLSearchParams({ subject: asunto, body: mensajeEnvio(cotizacion) });
  return `mailto:${cotizacion.cliente_email}?${parametros.toString().replace(/\+/g, "%20")}`;
}

/**
 * Número en formato internacional para `wa.me`, solo dígitos:
 * - empieza en 0 (como se escriben en Ecuador): se cambia el 0 por 593;
 * - 9 dígitos que empiezan en 9 (celular de Ecuador sin el 0): se antepone 593;
 * - 11 dígitos o más: ya trae el código de país y se deja tal cual.
 * Cualquier otro (por ejemplo, un fijo de 7 dígitos) no se puede saber de
 * qué país es: `null` (revisión de Esteban: el enlace salía sin país).
 */
export function telefonoWhatsapp(telefono: string): string | null {
  const digitos = telefono.replace(/\D/g, "");
  if (digitos.startsWith("0")) return `593${digitos.slice(1)}`;
  if (digitos.length === 9 && digitos.startsWith("9")) return `593${digitos}`;
  if (digitos.length >= 11) return digitos;
  return null;
}

/** Por qué no se puede enviar por WhatsApp, o `null` si se puede. */
export function problemaWhatsapp(cotizacion: CotizacionDetalle): string | null {
  if (!cotizacion.cliente_telefono) return "El cliente no tiene teléfono registrado";
  if (!telefonoWhatsapp(cotizacion.cliente_telefono)) {
    return "No se reconoce el país del teléfono del cliente: corrígelo en Clientes con el código de país (593…) o como celular (09…)";
  }
  return null;
}

/**
 * Enlace de WhatsApp con el mensaje prellenado. Igual que el correo, el
 * documento no viaja adjunto: hay que descargarlo aparte y mandarlo por
 * el chat. `null` si no hay teléfono o no se reconoce su país.
 */
export function enlaceWhatsappProforma(cotizacion: CotizacionDetalle): string | null {
  const numero = cotizacion.cliente_telefono ? telefonoWhatsapp(cotizacion.cliente_telefono) : null;
  if (!numero) return null;
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensajeEnvio(cotizacion))}`;
}
