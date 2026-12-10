/**
 * Layout sobre la imagen satelital (Paso 3 y confirmación), con Leaflet
 * real: terreno, caminos de proyectos anteriores y bloques.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { MapaLayout } from "@/components/MapaLayout";
import type { Punto } from "@/types/api";

import { rect } from "./utilidades";

afterEach(cleanup);

describe("MapaLayout (Leaflet real)", () => {
  const UBICACION = { latitud: -0.22, longitud: -78.51 };

  it("dibuja el terreno, los caminos y los bloques sobre la imagen satelital", () => {
    const { container } = render(
      <MapaLayout
        ubicacion={UBICACION}
        orientacionNorte={0}
        terreno={rect(100, 60) as Punto[]}
        caminos={[{ nombre: "Camino 1", vertices: [[0, 28], [100, 28], [100, 32], [0, 32]] }]}
        bloques={[
          { vertices: [[10, 0], [19, 0], [19, 14], [10, 14]], en_proporcion: true },
          { vertices: [[30, 0], [39, 0], [39, 14], [30, 14]], en_proporcion: false },
        ]}
      />,
    );
    expect(screen.getByRole("application", { name: "Mapa satelital con el layout: 2 bloques" })).toBeTruthy();
    const tiles = Array.from(container.querySelectorAll("img.leaflet-tile")).map((i) => i.getAttribute("src") ?? "");
    expect(tiles.every((src) => src.includes("World_Imagery"))).toBe(true);
    // Terreno + camino + 2 bloques
    expect(container.querySelectorAll(".leaflet-overlay-pane path")).toHaveLength(4);
    // El bloque no compacto va con borde punteado
    expect(container.querySelectorAll('.leaflet-overlay-pane path[stroke-dasharray="4 3"]')).toHaveLength(1);
  });

  it("con inversores, cada bloque va con el color de su inversor y la leyenda los cuenta", () => {
    const { container } = render(
      <MapaLayout
        ubicacion={UBICACION}
        orientacionNorte={0}
        terreno={rect(100, 60) as Punto[]}
        caminos={[]}
        bloques={[
          { vertices: [[10, 0], [19, 0], [19, 14], [10, 14]], en_proporcion: true, tipo: "A", inversor: 0 },
          { vertices: [[30, 0], [39, 0], [39, 14], [30, 14]], en_proporcion: true, tipo: "A", inversor: 1 },
        ]}
        inversores={[
          { numero: 1, bloques: 1, paneles: 48 },
          { numero: 2, bloques: 1, paneles: 48 },
        ]}
      />,
    );
    expect(screen.getByText("Inversor 1 · 1 bloque · 48 paneles")).toBeTruthy();
    expect(screen.getByText("Inversor 2 · 1 bloque · 48 paneles")).toBeTruthy();
    const rellenos = Array.from(container.querySelectorAll(".leaflet-overlay-pane path")).map((p) => p.getAttribute("fill"));
    // Inversor 1 azul (sky-600) e Inversor 2 verde (emerald-600), como sus tarjetas del Paso 2
    expect(rellenos).toContain("#0284c7");
    expect(rellenos).toContain("#059669");
  });
});
