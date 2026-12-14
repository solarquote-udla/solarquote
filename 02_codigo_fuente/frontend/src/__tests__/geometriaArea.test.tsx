/**
 * Áreas solo en metros cuadrados (revisión del 14 de diciembre): sin
 * hectáreas, que se veían como ruido en cada paso.
 */
import { describe, expect, it } from "vitest";

import { formatearArea } from "@/utils/geometria";
import { ATRIBUCION, ATRIBUCION_DIRECCIONES } from "@/utils/mapaSatelital";

describe("formatearArea", () => {
  it.each([
    [100, "100 m²"],
    [5878, "5.878 m²"],
    [12345.678, "12.345,68 m²"],
  ])("%d → %s, sin hectáreas", (m2, texto) => {
    expect(formatearArea(m2)).toBe(texto);
    expect(formatearArea(m2)).not.toMatch(/ha/);
  });
});

describe("créditos del mapa", () => {
  it("el de la imagen y el del buscador de direcciones", () => {
    expect(ATRIBUCION).toBe("Imagen: Esri, Maxar, Earthstar Geographics");
    expect(ATRIBUCION_DIRECCIONES).toBe("Direcciones: © OpenStreetMap");
  });
});
