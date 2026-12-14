/**
 * Layout sobre la imagen satelital (Paso 3 y confirmación): terreno y
 * bloques, para ver si la planta calza en el terreno real (revisión del
 * 16 de noviembre, Lenin). Los caminos solo aparecen en proyectos que los
 * tenían antes de la revisión del 2 de diciembre.
 *
 * Todo llega en metros del plano. El mapa lo pasa a latitud y longitud
 * con el punto de ubicación del proyecto y la orientación del norte del
 * terreno (utils/terrenoMapa.ts), igual que el Paso 1.
 */
import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";

import { LeyendaInversores, type InversorLeyenda } from "@/components/LeyendaInversores";
import { ETIQUETAS_TIPO_CAMINO, TipoCamino, type Punto } from "@/types/api";
import { colorInversor } from "@/utils/inversores";
import { crearMapaSatelital } from "@/utils/mapaSatelital";
import { aMapa, type Coordenadas } from "@/utils/terrenoMapa";

export interface BloqueMapa {
  vertices: Punto[];
  en_proporcion: boolean;
  /** Letra del tipo y paneles, para el texto al pasar el mouse */
  tipo?: string;
  paneles_largo?: number;
  paneles_ancho?: number;
  /** Inversor al que va: 0 = Inversor 1. Solo se usa con `inversores`. */
  inversor?: number;
}

export interface CaminoMapa {
  vertices: Punto[];
  nombre: string | null;
  /** Interno o de mantenimiento: los bloques se pegan a él y va punteado en azul */
  tipo?: TipoCamino;
}

interface Props {
  ubicacion: Coordenadas;
  /** Grados del norte en sentido horario desde +Y del plano; null = arriba */
  orientacionNorte: number | null;
  terreno: Punto[];
  caminos: CaminoMapa[];
  bloques: BloqueMapa[];
  /** Con esto, los bloques se pintan por inversor, como en el plano */
  inversores?: InversorLeyenda[];
  alto?: string;
}

const AMARILLO = "#f59e0b";
const GRIS_CAMINO = "#cbd5e1";
/** Mismo color de los bloques que el plano (sky-600). */
const COLOR_BLOQUE = "#0284c7";

export function MapaLayout({ ubicacion, orientacionNorte, terreno, caminos, bloques, inversores, alto = "h-[32rem]" }: Props) {
  const porInversor = (inversores?.length ?? 0) > 0;
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<L.Map | null>(null);
  const capaFija = useRef<L.LayerGroup | null>(null);
  const leyenda = useRef<HTMLDivElement>(null);
  // El mapa se encuadra en el terreno una vez; después el usuario manda
  const encuadrado = useRef(false);
  const norte = orientacionNorte ?? 0;

  // Conversión del plano al mapa, estable mientras no cambie la ubicación
  const conversion = useMemo(
    () => ({
      aGeo: (p: Punto): L.LatLngTuple => {
        const c = aMapa(ubicacion, p, norte);
        return [c.latitud, c.longitud];
      },
    }),
    [ubicacion, norte],
  );

  // Crear el mapa una sola vez
  useEffect(() => {
    if (!contenedor.current) return;
    const m = crearMapaSatelital(contenedor.current, [ubicacion.latitud, ubicacion.longitud], 17);
    capaFija.current = L.layerGroup().addTo(m);
    mapa.current = m;
    return () => {
      m.remove();
      mapa.current = null;
    };
    // La ubicación inicial solo centra el mapa; el encuadre lo hace el efecto de abajo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Terreno, caminos y bloques
  useEffect(() => {
    const m = mapa.current;
    const capa = capaFija.current;
    if (!m || !capa) return;
    capa.clearLayers();
    const { aGeo } = conversion;

    if (terreno.length >= 3) {
      const contorno = L.polygon(terreno.map(aGeo), { color: AMARILLO, weight: 2, fill: false, interactive: false }).addTo(capa);
      if (!encuadrado.current) {
        // Margen extra abajo para que la leyenda no tape los bloques
        const abajo = 24 + (leyenda.current?.offsetHeight ?? 0);
        m.fitBounds(contorno.getBounds(), { paddingTopLeft: [24, 24], paddingBottomRight: [24, abajo], maxZoom: 19 });
        encuadrado.current = true;
      }
    }
    for (const c of caminos) {
      if (c.vertices.length < 3) continue;
      const guia = c.tipo !== undefined && c.tipo !== TipoCamino.ACCESO;
      const estilo = guia
        ? { color: "#0284c7", weight: 2, dashArray: "6 4", fillColor: "#bae6fd", fillOpacity: 0.75 }
        : { color: "#64748b", weight: 1, fillColor: GRIS_CAMINO, fillOpacity: 0.75 };
      const etiqueta = [c.nombre ?? "Camino", c.tipo ? ETIQUETAS_TIPO_CAMINO[c.tipo] : null].filter(Boolean).join(" · ");
      L.polygon(c.vertices.map(aGeo), estilo).bindTooltip(etiqueta, { sticky: true }).addTo(capa);
    }
    for (const b of bloques) {
      const poligono = L.polygon(b.vertices.map(aGeo), {
        color: b.en_proporcion ? "#ffffff" : AMARILLO,
        weight: b.en_proporcion ? 0.5 : 1.5,
        dashArray: b.en_proporcion ? undefined : "4 3",
        fillColor: porInversor ? colorInversor(b.inversor ?? 0).hex : COLOR_BLOQUE,
        fillOpacity: 0.85,
        interactive: b.tipo !== undefined,
      });
      // En el mapa la letra casi no se lee: va al pasar el mouse
      if (b.tipo !== undefined) {
        const medida = b.paneles_largo && b.paneles_ancho ? ` · ${b.paneles_largo} × ${b.paneles_ancho}` : "";
        poligono.bindTooltip(`Bloque ${b.tipo}${medida}${porInversor ? ` · Inversor ${(b.inversor ?? 0) + 1}` : ""}`, { sticky: true });
      }
      poligono.addTo(capa);
    }
  }, [conversion, terreno, caminos, bloques, porInversor]);

  return (
    <div className="relative">
      <div
        ref={contenedor}
        className={`${alto} w-full overflow-hidden rounded-xl border border-acero-300`}
        role="application"
        aria-label={`Mapa satelital con el layout: ${bloques.length} bloques`}
      />
      <div
        className="pointer-events-none absolute right-3 top-3 z-[400] flex h-11 w-11 flex-col items-center justify-center rounded-full shadow-md"
        style={{ background: "#ffffff", color: "#0f172a" }}
        aria-hidden="true"
      >
        <span className="text-xs font-bold leading-none">N</span>
        <span className="text-base leading-none">↑</span>
      </div>
      {porInversor && (
        <div
          ref={leyenda}
          className="pointer-events-none absolute bottom-3 left-3 z-[400] flex max-w-[calc(100%-1.5rem)] flex-wrap gap-x-3 gap-y-1 rounded-md bg-white/90 px-3 py-1.5 text-xs text-slate-700 shadow-sm"
        >
          <LeyendaInversores inversores={inversores ?? []} />
        </div>
      )}
    </div>
  );
}
