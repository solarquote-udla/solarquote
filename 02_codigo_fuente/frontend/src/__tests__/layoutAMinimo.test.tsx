/**
 * "Solo bloques completos" del Paso 3 (revisión del 6 de diciembre, en vez
 * del campo "A mínimo" de SQ-170): marcada, el backend recibe A mínimo = A
 * y no pone bloques más cortos al final de las columnas; sin marcar, 1.
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LayoutPage } from "@/pages/LayoutPage";
import * as layout from "@/services/layout";

import { montar } from "./utilidades";

vi.mock("@/services/proyectos", async () => {
  const { PROYECTO } = await import("./utilidades");
  return { obtenerProyecto: vi.fn(async () => PROYECTO), actualizarProyecto: vi.fn() };
});
vi.mock("@/services/equipo", () => ({
  obtenerEquipo: vi.fn(async () => ({
    proyecto_id: 5,
    panel: { marca: "A", modelo: "B", potencia_wp: 580, largo_mm: 2278, ancho_mm: 1134, voc_v: 52, vmp_v: 43 },
    angulo_montaje: 15,
    inversores: [{ marca: "H", modelo: "M", potencia_kw: 160, vmax_v: null, vmin_v: null, mppts: null, strings_por_mppt: null }],
    potencia_objetivo_kwp: null,
    calculos: { area_panel_m2: 2.58, separacion: null, strings: [null], sugerencia: null, advertencias: [] },
  })),
  guardarEquipo: vi.fn(),
  listarPanelesReferencia: vi.fn(async () => []),
}));
vi.mock("@/services/layout", () => ({
  obtenerLayout: vi.fn(async () => null),
  // No resuelve: solo interesa con qué parámetros se llamó
  generarLayout: vi.fn(() => new Promise(() => {})),
}));
vi.mock("@/services/inversores", () => ({ listarInversores: vi.fn(async () => []) }));
vi.mock("@/services/terreno", async () => {
  const { TERRENO, rect } = await import("./utilidades");
  return { obtenerTerreno: vi.fn(async () => TERRENO(rect(100, 60))) };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const paso3 = () => montar(<LayoutPage />, "/generar/5/layout", ["/generar/:proyectoId/layout"]);

describe("Solo bloques completos (Paso 3)", () => {
  const generar = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Generar layout" })));

  it("parte sin marcar: se envía A mínimo = 1, se usa todo el espacio", async () => {
    paso3();
    const casilla = (await screen.findByLabelText("Solo bloques completos")) as HTMLInputElement;
    expect(casilla.checked).toBe(false);
    expect(screen.queryByLabelText("A mínimo")).toBeNull();
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ paneles_largo: 4, paneles_ancho_minimo: 1 });
  });

  it("marcada y con A vacío, el A mínimo es 3 × L, el bloque compacto", async () => {
    paso3();
    fireEvent.click(await screen.findByLabelText("Solo bloques completos"));
    await generar();
    // L = 4: 12
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ paneles_ancho: null, paneles_ancho_minimo: 12 });
  });

  it("marcada y con A escrito, el A mínimo es ese A", async () => {
    paso3();
    fireEvent.click(await screen.findByLabelText("Solo bloques completos"));
    fireEvent.change(screen.getByLabelText("Paneles en el ancho (A)"), { target: { value: "10" } });
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ paneles_ancho: 10, paneles_ancho_minimo: 10 });
  });
});
