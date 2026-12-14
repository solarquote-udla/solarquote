/**
 * Bloque del Paso 3 según la revisión con HEXtructure del 17 de noviembre
 * de 2026: L y A a mano, aviso de bloque compacto (A = 3 × L) sin
 * bloquear y paneles dibujados en el bloque. Desde el 2 de diciembre la
 * pantalla no pide la tolerancia ni las separaciones: las pone el backend.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { VistaLayout } from "@/components/VistaLayout";
import { LayoutPage } from "@/pages/LayoutPage";
import * as layout from "@/services/layout";
import { aCompacto, divisionesPaneles, esCompacto } from "@/utils/bloque";
import type { Punto } from "@/types/api";

import { montar, rect } from "./utilidades";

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
}));
vi.mock("@/services/layout", () => ({
  obtenerLayout: vi.fn(async () => null),
  generarLayout: vi.fn(() => new Promise(() => {})),
}));
vi.mock("@/services/inversores", () => ({ listarInversores: vi.fn(async () => []) }));
vi.mock("@/services/terreno", async () => {
  const { TERRENO, rect: r } = await import("./utilidades");
  return { obtenerTerreno: vi.fn(async () => TERRENO(r(100, 60))) };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Reglas del bloque", () => {
  it.each([
    [2, 6],
    [4, 12],
    [8, 24],
  ])("L = %i: el bloque compacto tiene A = %i", (l, a) => {
    expect(aCompacto(l)).toBe(a);
    expect(esCompacto(l, a, 0.2)).toBe(true);
  });

  it.each([
    [4, 28],
    [22, 28],
    [2, 30],
  ])("los bloques reales %i × %i no son compactos", (l, a) => {
    expect(esCompacto(l, a, 0.2)).toBe(false);
  });

  it("dibuja L − 1 y A − 1 divisiones entre paneles", () => {
    const vertices: Punto[] = [
      [10, 0],
      [10, 30],
      [0, 30],
      [0, 0],
    ];
    const trazo = divisionesPaneles({ vertices, paneles_largo: 4, paneles_ancho: 12 });
    expect(trazo.match(/M/g)).toHaveLength(3 + 11);
    // La primera división del largo, a un cuarto de 0 a 10
    expect(trazo.startsWith("M2.5,0L2.5,30")).toBe(true);
  });
});

describe("Plano con los paneles", () => {
  it("cada bloque lleva sus paneles dibujados", () => {
    const bloque = (clave: number, x: number) => ({
      clave,
      vertices: [
        [x + 9, 0],
        [x + 9, 14],
        [x, 14],
        [x, 0],
      ] as Punto[],
      tipo: "A",
      paneles_largo: 4,
      paneles_ancho: 12,
      en_proporcion: true,
    });
    render(<VistaLayout terreno={rect(40, 20) as Punto[]} caminos={[]} bloques={[bloque(0, 0), bloque(1, 12)]} orientacionNorte={0} />);
    const trazos = screen.getAllByTestId("paneles-bloque");
    expect(trazos).toHaveLength(2);
    expect(trazos[0].getAttribute("d")?.match(/M/g)).toHaveLength(14);
  });
});

describe("Paso 3: L y A a mano", () => {
  const paso3 = () => montar(<LayoutPage />, "/generar/5/layout", ["/generar/:proyectoId/layout"]);
  const escribir = (etiqueta: string, valor: string) =>
    fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });
  const generar = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Generar layout" })));

  const aMano = () => fireEvent.click(screen.getByRole("button", { name: "Ingresar a mano" }));

  it("A sale solo con 3 × L, bloqueado, y se envía vacío; la tolerancia y las separaciones las pone el backend", async () => {
    paso3();
    await screen.findByLabelText("Paneles en el ancho (A)");
    // L = 4: A = 12, bloqueado (revisión del 13 de diciembre)
    const ancho = screen.getByLabelText("Paneles en el ancho (A)") as HTMLInputElement;
    expect([ancho.value, ancho.disabled]).toEqual(["12", true]);
    expect(screen.getByText("A = 3 × L, bloque compacto")).toBeTruthy();
    escribir("Paneles en el largo (L)", "10");
    expect(ancho.value).toBe("30");
    escribir("Paneles en el largo (L)", "4");
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByText(/Uno al lado del otro|Uno detrás de otro|Si lo dejas vacío/)).toBeNull();
    expect(screen.queryByText(/Tolerancia/)).toBeNull();
    expect(screen.queryByLabelText(/Separación/)).toBeNull();
    await generar();
    const datos = vi.mocked(layout.generarLayout).mock.calls[0][1];
    expect(datos).toMatchObject({ paneles_largo: 4, paneles_ancho: null });
    expect(datos).not.toHaveProperty("tolerancia_proporcion");
    expect(datos).not.toHaveProperty("separacion_paneles_largo_m");
    expect(datos).not.toHaveProperty("separacion_paneles_ancho_m");
  });

  it("sin L válido, A queda vacío", async () => {
    paso3();
    await screen.findByLabelText("Paneles en el ancho (A)");
    escribir("Paneles en el largo (L)", "");
    expect((screen.getByLabelText("Paneles en el ancho (A)") as HTMLInputElement).value).toBe("");
  });

  it("«Ingresar a mano» desbloquea A desde 3 × L y «Usar 3 × L» lo vuelve a calcular", async () => {
    paso3();
    await screen.findByLabelText("Paneles en el ancho (A)");
    aMano();
    const ancho = screen.getByLabelText("Paneles en el ancho (A)") as HTMLInputElement;
    expect([ancho.value, ancho.disabled]).toEqual(["12", false]);
    escribir("Paneles en el ancho (A)", "13");
    fireEvent.click(screen.getByRole("button", { name: "Usar 3 × L" }));
    expect([ancho.value, ancho.disabled]).toEqual(["12", true]);
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ paneles_largo: 4, paneles_ancho: null });
  });

  it("un layout guardado con A escrito abre con A a mano", async () => {
    vi.mocked(layout.obtenerLayout).mockResolvedValueOnce({
      proyecto_id: 5,
      parametros: { paneles_largo: 10, paneles_ancho: 28, pasillo_este_oeste_m: 1.5, pasillo_norte_sur_m: 1.5, tolerancia_proporcion: 0.2, capacidad_deseada_kwp: null, paneles_ancho_minimo: 28, orientacion_bloques: "mejor" },
      bloques: [], tipos: [], total_paneles: 0, potencia_kwp: 0, paneles_ancho_ideal: 30, largo_bloque_m: 23.8, ancho_bloque_m: 31.8,
      separacion_este_oeste_m: 1.5, separacion_norte_sur_m: 1.5, area_util_m2: 6000, area_ocupada_m2: 0, capacidad: null,
      inversores: [], inversores_sugeridos: 1, advertencias: [], angulo_norte: 0, lado_menor_m: 1.134, paneles_por_orientacion: null,
      ediciones_manuales: 0, desactualizado: false, created_at: "2026-12-13T10:00:00Z", updated_at: "2026-12-13T10:00:00Z",
    } as never);
    paso3();
    await screen.findByRole("button", { name: "Usar 3 × L" });
    const ancho = screen.getByLabelText("Paneles en el ancho (A)") as HTMLInputElement;
    expect([ancho.value, ancho.disabled]).toEqual(["28", false]);
    expect(screen.getByText("Escrito a mano")).toBeTruthy();
  });

  it("un bloque no compacto se genera igual", async () => {
    paso3();
    await screen.findByLabelText("Paneles en el ancho (A)");
    escribir("Paneles en el largo (L)", "8");
    aMano();
    escribir("Paneles en el ancho (A)", "13");
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ paneles_largo: 8, paneles_ancho: 13 });
  });

  it("acepta los L grandes de las plantas reales", async () => {
    paso3();
    await screen.findByLabelText("Paneles en el ancho (A)");
    escribir("Paneles en el largo (L)", "22");
    aMano();
    escribir("Paneles en el ancho (A)", "28");
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ paneles_largo: 22, paneles_ancho: 28 });
  });

  it.each([
    ["Paneles en el largo (L)", "5", /L: debe ser un número par/],
    ["Paneles en el largo (L)", "42", /L: debe ser un número par entre 2 y 40/],
    ["Paneles en el ancho (A)", "0", /Revisa A/],
    ["Paneles en el ancho (A)", "2,5", /Revisa A/],
  ])("%s = %j no genera", async (etiqueta, valor, mensaje) => {
    paso3();
    await screen.findByLabelText("Paneles en el ancho (A)");
    aMano();
    escribir(etiqueta, valor);
    await generar();
    expect(layout.generarLayout).not.toHaveBeenCalled();
    expect(screen.getByText(mensaje)).toBeTruthy();
  });

});
