/**
 * Mapa satelital compartido por el Paso 1 (ubicación y terreno) y el
 * Paso 3 (caminos y bloques): la misma imagen, atribución y norte arriba.
 *
 * La imagen satelital es de Esri (World Imagery). La URL se puede cambiar
 * con VITE_MAPA_TILES_URL, por ejemplo para usar una clave propia.
 *
 * Revisión del 20 de diciembre:
 * - Encima del satélite van los nombres de calles, barrios y lugares
 *   (capas de referencia de Esri), como en Google Maps, y se puede pasar a
 *   una vista de calles.
 * - Al acercarse más allá de lo que tiene la imagen, Esri devolvía un
 *   recuadro gris con "Map data not yet available". Ahora se usa la última
 *   imagen que existe y se agranda.
 */
import L from "leaflet";

const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
export const TILES_URL: string = import.meta.env.VITE_MAPA_TILES_URL ?? `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`;
/** Calles y sus nombres, transparente, para ir encima del satélite */
const CALLES_ENCIMA_URL = `${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`;
/** Ciudades, barrios y lugares, transparente, para ir encima del satélite */
const LUGARES_ENCIMA_URL = `${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`;
/** Mapa de calles, para quien prefiera ubicarse sin la imagen */
const CALLES_URL = `${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`;

export const ATRIBUCION = "Imagen: Esri, Maxar, Earthstar Geographics";
const ATRIBUCION_NOMBRES = "Nombres y calles: Esri";
/** Crédito del buscador de direcciones (Nominatim, licencia ODbL): va en la esquina del mapa del Paso 1. */
export const ATRIBUCION_DIRECCIONES = "Direcciones: © OpenStreetMap";
export const ZOOM_MAXIMO = 20;
/**
 * Hasta este zoom hay imagen en las ciudades y pueblos de Ecuador. Más
 * cerca, Leaflet agranda la de este zoom en vez de pedir una que no existe.
 */
export const ZOOM_IMAGEN = 18;
/**
 * Los nombres de calles y lugares, y el mapa de calles, se piden hasta este
 * zoom: más cerca, Esri agrega los números de casa y quedaba mucho ruido
 * (revisión del 20 de diciembre). Se agranda la de este nivel.
 */
const ZOOM_NOMBRES = 17;

/** Satélite con nombres encima; se puede cambiar a la vista de calles. */
export function crearMapaSatelital(contenedor: HTMLElement, centro: L.LatLngTuple, zoom: number): L.Map {
  const mapa = L.map(contenedor, { center: centro, zoom, maxZoom: ZOOM_MAXIMO, worldCopyJump: true });
  const satelite = L.layerGroup([
    L.tileLayer(TILES_URL, { attribution: ATRIBUCION, maxZoom: ZOOM_MAXIMO, maxNativeZoom: ZOOM_IMAGEN }),
    L.tileLayer(CALLES_ENCIMA_URL, { attribution: ATRIBUCION_NOMBRES, maxZoom: ZOOM_MAXIMO, maxNativeZoom: ZOOM_NOMBRES }),
    L.tileLayer(LUGARES_ENCIMA_URL, { maxZoom: ZOOM_MAXIMO, maxNativeZoom: ZOOM_NOMBRES }),
  ]);
  const calles = L.tileLayer(CALLES_URL, { attribution: "Mapa: Esri", maxZoom: ZOOM_MAXIMO, maxNativeZoom: ZOOM_NOMBRES });
  satelite.addTo(mapa);
  // Arriba, debajo del zoom: abajo a la izquierda va la leyenda del Paso 3 (revisión de Esteban del #203)
  L.control.layers({ Satélite: satelite, Calles: calles }, undefined, { position: "topleft", collapsed: false }).addTo(mapa);
  return mapa;
}

/** Texto (por ejemplo, un largo) centrado en un punto y corrido `dx`, `dy` píxeles. */
export function iconoTexto(texto: string, [dx, dy]: [number, number] = [0, 0]): L.DivIcon {
  return L.divIcon({
    className: "",
    html: `<div class="etiqueta-lado" style="transform:translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px));display:inline-block;white-space:nowrap;padding:1px 5px;border-radius:4px;background:#0f172acc;color:#fff;font-size:11px;font-weight:600">${texto}</div>`,
    iconSize: [0, 0],
  });
}
