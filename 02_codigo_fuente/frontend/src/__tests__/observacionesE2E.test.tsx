/**
 * Observaciones de las pruebas E2E con el caso de referencia (13 de diciembre): montos y
 * cantidades con el formato de Ecuador, y la leyenda del plano fuera del
 * dibujo.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { VistaLayout } from "@/components/VistaLayout";
import { formatoCantidad, formatoMoneda } from "@/utils/dinero";

afterEach(cleanup);

describe("Formato de Ecuador", () => {
  it("los montos van como en la proforma", () => {
    expect(formatoMoneda(6264)).toBe("$ 6.264,00");
    expect(formatoMoneda("436.77")).toBe("$ 436,77");
    expect(formatoMoneda("34639.35")).toBe("$ 34.639,35");
    expect(formatoMoneda(null)).toBe("—");
  });

  it("las cantidades llevan punto de miles desde 1.000", () => {
    expect(formatoCantidad(1044)).toBe("1.044");
    expect(formatoCantidad(1680)).toBe("1.680");
    expect(formatoCantidad(870)).toBe("870");
  });
});

describe("Plano del caso de referencia", () => {
  it("la leyenda va debajo del dibujo, no encima", () => {
    const terreno: [number, number][] = [[0, 0], [29, -26], [122, 100], [92, 122]];
    render(<VistaLayout terreno={terreno} caminos={[]} bloques={[]} orientacionNorte={0} />);
    const dibujo = screen.getByRole("img", { name: "Plano del layout solar" });
    const leyenda = screen.getByText("No compacto").closest("div") as HTMLElement;
    expect(dibujo.parentElement?.contains(leyenda)).toBe(false);
    expect(leyenda.className).not.toContain("absolute");
  });
});
