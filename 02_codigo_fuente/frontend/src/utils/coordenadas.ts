/**
 * Coordenadas del mapa. Leaflet repite el mundo hacia los lados: al
 * desplazarse mucho, la longitud de un clic puede salir fuera de
 * -180..180 (por ejemplo -437,24). Aquí se lleva al rango real.
 */

/** Redondeo a 6 decimales: unos 11 cm, más que suficiente para un terreno. */
export const redondearCoordenada = (n: number) => Math.round(n * 1e6) / 1e6;

/** Longitud equivalente dentro de -180..180. */
export function normalizarLongitud(longitud: number): number {
  const ajustada = ((((longitud + 180) % 360) + 360) % 360) - 180;
  // -180 y 180 son el mismo meridiano: se usa 180 para no devolver -180 por redondeo
  return redondearCoordenada(ajustada === -180 ? 180 : ajustada);
}

/** Grados, minutos y segundos ("1°03'54.9\"S") a grados decimales, o null. */
function desdeGms(parte: string): number | null {
  const m = parte.trim().match(/^(\d{1,3})\s*°\s*(\d{1,2})\s*['′]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″]|'')?\s*([NSEOW])$/i);
  if (!m) return null;
  const valor = Number(m[1]) + Number(m[2]) / 60 + Number(m[3].replace(",", ".")) / 3600;
  return /[SOW]/i.test(m[4]) ? -valor : valor;
}

/**
 * Latitud y longitud escritas en el buscador del Paso 1 (revisión del 1 de
 * diciembre: el buscador de direcciones no entiende coordenadas y llevaba
 * al lugar con nombre más cercano, a cientos de metros). Acepta lo que
 * copia Google Maps: "-1.065716, -80.652829" o "1°03'54.9\"S 80°39'08.4\"W";
 * también "-1.065716,-80.652829", "-1,065716; -80,652829" o con un espacio.
 * Devuelve null si el texto no son dos coordenadas válidas; un solo número
 * con coma decimal ("0,19") no lo es.
 */
export function leerCoordenadas(texto: string): { latitud: number; longitud: number } | null {
  const limpio = texto.trim();
  let latitud: number | null = null;
  let longitud: number | null = null;

  const gms = limpio.match(/^(.+?[NS])\s*,?\s*(.+?[EOW])$/i);
  if (gms) {
    latitud = desdeGms(gms[1]);
    longitud = desdeGms(gms[2]);
  } else {
    const numero = "(-?\\d{1,3}(?:[.,]\\d+)?)";
    const conPunto = limpio.match(/^(-?\d{1,3}(?:\.\d+)?)(\s*,\s*|\s+)(-?\d{1,3}(?:\.\d+)?)$/);
    // Una coma pegada a los dos números puede ser la coma decimal de un solo
    // número ("0,19" no es latitud 0 y longitud 19, revisión de Esteban):
    // sin espacio, la coma solo separa si los dos números traen punto decimal.
    const ambigua = conPunto !== null && conPunto[2] === "," && !(conPunto[1].includes(".") && conPunto[3].includes("."));
    const conComa = limpio.match(new RegExp(`^${numero}\\s*;\\s*${numero}$`)) ?? limpio.match(new RegExp(`^${numero}\\s+${numero}$`));
    const partes = conPunto && !ambigua ? [conPunto[1], conPunto[3]] : conComa ? [conComa[1], conComa[2]] : null;
    if (partes) {
      latitud = Number(partes[0].replace(",", "."));
      longitud = Number(partes[1].replace(",", "."));
    }
  }

  if (latitud === null || longitud === null || !Number.isFinite(latitud) || !Number.isFinite(longitud)) return null;
  if (Math.abs(latitud) > 90 || Math.abs(longitud) > 180) return null;
  return { latitud: redondearCoordenada(latitud), longitud: redondearCoordenada(longitud) };
}
