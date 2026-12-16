/**
 * Los caminos internos y de mantenimiento se distinguen en el plano: los
 * bloques se pegan a ellos (revisión del 30 de noviembre).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { VistaLayout } from "@/components/VistaLayout";

afterEach(cleanup);

const TERRENO: [number, number][] = [[0, 0], [100, 0], [100, 60], [0, 60]];
const ACCESO: [number, number][] = [[0, 28], [100, 28], [100, 32], [0, 32]];
const MANTENIMIENTO: [number, number][] = [[48, 0], [52, 0], [52, 60], [48, 60]];

describe("Plano: caminos guía", () => {
  it("el de mantenimiento va punteado y la leyenda distingue los dos", () => {
    const { container } = render(
      <VistaLayout terreno={TERRENO} caminos={[ACCESO, MANTENIMIENTO]} caminosGuia={[false, true]} bloques={[]} orientacionNorte={0} />,
    );
    expect(container.querySelectorAll('polygon[data-guia="si"]')).toHaveLength(1);
    expect(screen.getByText("Camino de acceso")).toBeTruthy();
    expect(screen.getByText("Camino interno o de mantenimiento")).toBeTruthy();
  });

  it("sin caminos guía la leyenda queda como antes", () => {
    const { container } = render(<VistaLayout terreno={TERRENO} caminos={[ACCESO]} bloques={[]} orientacionNorte={0} />);
    expect(container.querySelectorAll('polygon[data-guia="si"]')).toHaveLength(0);
    expect(screen.getByText("Camino")).toBeTruthy();
    expect(screen.queryByText("Camino interno o de mantenimiento")).toBeNull();
  });

  it("sin caminos la leyenda solo muestra los bloques", () => {
    render(<VistaLayout terreno={TERRENO} caminos={[]} bloques={[]} orientacionNorte={0} />);
    expect(screen.getByText("Bloque")).toBeTruthy();
    expect(screen.queryByText("Camino")).toBeNull();
    expect(screen.queryByText(/Inversor/)).toBeNull();
  });

  it("No compacto sale en la leyenda solo si algún bloque no lo es (revisión de Joseph del #164)", () => {
    const bloque = (clave: number, en_proporcion: boolean) => ({
      clave, tipo: "A", paneles_largo: 4, paneles_ancho: 12, en_proporcion,
      vertices: [[clave * 10, 0], [clave * 10 + 9, 0], [clave * 10 + 9, 14], [clave * 10, 14]] as [number, number][],
    });
    const { rerender } = render(<VistaLayout terreno={TERRENO} caminos={[]} bloques={[bloque(0, true), bloque(1, true)]} orientacionNorte={0} />);
    expect(screen.queryByText("No compacto")).toBeNull();

    rerender(<VistaLayout terreno={TERRENO} caminos={[]} bloques={[bloque(0, true), bloque(1, false)]} orientacionNorte={0} />);
    expect(screen.getByText("No compacto")).toBeTruthy();
  });
});
