/**
 * Búsqueda de direcciones para el mapa del Paso 1 (OpenStreetMap,
 * Nominatim). Es un servicio gratuito con reglas de uso: una búsqueda por
 * acción del usuario (no mientras escribe) y la atribución visible. La URL
 * se puede cambiar con VITE_GEOCODER_URL.
 *
 * Revisión del 16 de diciembre: "Fernández Salvador, Quito" llevaba al
 * Carchi. La búsqueda libre de Nominatim pesa igual cada palabra, así que
 * una calle con el mismo nombre en otra provincia podía salir primero.
 * Ahora, si el texto trae una coma ("calle, ciudad"), primero se busca por
 * campos (calle y ciudad); si eso no encuentra nada, se hace la búsqueda
 * libre. En los dos casos van primero los resultados que están en la
 * ciudad escrita.
 *
 * Cada resultado trae un nombre corto (la calle o el lugar) y aparte el
 * barrio, la ciudad y la provincia, en vez del nombre completo de
 * Nominatim con todos los sectores y el código postal.
 */

export interface ResultadoDireccion {
  /** La calle o el lugar: "Fernández Salvador" */
  nombre: string;
  /** Barrio, ciudad y provincia: "La Concepción, Quito, Pichincha". Null si no hay detalle. */
  detalle: string | null;
  latitud: number;
  longitud: number;
}

interface ResultadoNominatim {
  display_name: string;
  lat: string;
  lon: string;
  address?: Record<string, string>;
}

const URL_BUSQUEDA = import.meta.env.VITE_GEOCODER_URL ?? "https://nominatim.openstreetmap.org/search";

/** Los proyectos de HEXtructure están en Ecuador: se busca solo ahí. */
const PAISES = "ec";
const MAXIMO = 5;
/** Nominatim pide como máximo una consulta por segundo */
export const ESPERA_ENTRE_CONSULTAS_MS = 1000;

const esperar = (ms: number) => new Promise((listo) => setTimeout(listo, ms));

/** Campos de la dirección que pueden nombrar la ciudad o el cantón. */
const CAMPOS_LUGAR = ["city", "town", "village", "municipality", "county", "state_district", "state", "suburb"];

/** Barrio, ciudad y provincia, en ese orden, sin repetir */
const CAMPOS_DETALLE = [
  ["neighbourhood", "suburb", "quarter", "hamlet"],
  ["city", "town", "village", "municipality", "county"],
  ["state"],
];

/** Sin tildes ni mayúsculas, para comparar "Quito" con "quito" o "Pichincha" con "pichincha". */
function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

/**
 * "Fernández Salvador, Quito" → calle "Fernández Salvador", ciudad "Quito".
 * Con más de dos partes ("Av. Amazonas, Quito, Pichincha"), la calle es la
 * primera y la ciudad la segunda. Sin coma no se separa.
 */
export function separarDireccion(texto: string): { calle: string; ciudad: string } | null {
  const partes = texto
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (partes.length < 2) return null;
  return { calle: partes[0], ciudad: partes[1] };
}

function estaEn(resultado: ResultadoNominatim, ciudad: string): boolean {
  const buscada = normalizar(ciudad);
  const lugares = CAMPOS_LUGAR.map((c) => resultado.address?.[c]).filter((v): v is string => Boolean(v));
  if (lugares.some((l) => normalizar(l) === buscada)) return true;
  // Sin detalle de la dirección, se mira el nombre completo
  return normalizar(resultado.display_name)
    .split(",")
    .some((parte) => parte.trim() === buscada);
}

/** Nombre corto y detalle, a partir de la dirección que devuelve Nominatim. */
function aResultado(r: ResultadoNominatim): ResultadoDireccion {
  const a = r.address ?? {};
  const calle = a.road ? [a.road, a.house_number].filter(Boolean).join(" ") : null;
  const nombre = calle ?? r.display_name.split(",")[0].trim();
  const detalle: string[] = [];
  for (const campos of CAMPOS_DETALLE) {
    const valor = campos.map((c) => a[c]).find(Boolean);
    if (valor && valor !== nombre && !detalle.includes(valor)) detalle.push(valor);
  }
  if (detalle.length === 0) {
    // Sin detalle de la dirección: lo que sigue al nombre, sin el país ni el código postal
    detalle.push(
      ...r.display_name
        .split(",")
        .slice(1)
        .map((p) => p.trim())
        .filter((p) => p && p !== "Ecuador" && !/^\d+$/.test(p))
        .slice(-3),
    );
  }
  return { nombre, detalle: detalle.length ? detalle.join(", ") : null, latitud: Number(r.lat), longitud: Number(r.lon) };
}

async function consultar(parametros: Record<string, string>, signal?: AbortSignal): Promise<ResultadoNominatim[]> {
  const consulta = new URLSearchParams({
    ...parametros,
    format: "jsonv2",
    addressdetails: "1",
    limit: String(MAXIMO),
    countrycodes: PAISES,
    "accept-language": "es",
  });
  const respuesta = await fetch(`${URL_BUSQUEDA}?${consulta}`, { signal, headers: { Accept: "application/json" } });
  if (!respuesta.ok) throw new Error(`El buscador respondió ${respuesta.status}`);
  return (await respuesta.json()) as ResultadoNominatim[];
}

export async function buscarDireccion(texto: string, signal?: AbortSignal): Promise<ResultadoDireccion[]> {
  const partes = separarDireccion(texto);
  let encontrados: ResultadoNominatim[] = [];
  if (partes) {
    // Una sola consulta en el caso común; la libre solo si esta no encuentra nada
    encontrados = await consultar({ street: partes.calle, city: partes.ciudad }, signal);
  }
  if (encontrados.length === 0) {
    // La segunda consulta, un segundo después de la primera (revisión de Esteban del #203)
    if (partes) await esperar(ESPERA_ENTRE_CONSULTAS_MS);
    encontrados = await consultar({ q: texto }, signal);
  }
  if (partes) {
    // Los de la ciudad escrita primero, sin cambiar el orden entre ellos
    encontrados = [
      ...encontrados.filter((r) => estaEn(r, partes.ciudad)),
      ...encontrados.filter((r) => !estaEn(r, partes.ciudad)),
    ];
  }
  return encontrados.slice(0, MAXIMO).map(aResultado);
}
