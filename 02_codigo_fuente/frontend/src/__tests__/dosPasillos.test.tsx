/**
 * Paso 3: los dos pasillos (pedido del 28 de noviembre; backend en el #114).
 * Entre columnas de bloques va en pasillo_este_oeste_m y dentro de la
 * columna en pasillo_norte_sur_m.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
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
  obtenerLayout: vi.fn(async () => null as unknown),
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


/** Layout guardado con los pasillos medidos en un plano real de HEXtructure. */
const LAYOUT = {
  proyecto_id: 5,
  parametros: { paneles_largo: 4, pasillo_este_oeste_m: 2.26, pasillo_norte_sur_m: 0.95, tolerancia_proporcion: 0.2, capacidad_deseada_kwp: null, paneles_ancho_minimo: 1, orientacion_bloques: "norte" },
  bloques: [],
  tipos: [],
  total_paneles: 0, potencia_kwp: 0, paneles_ancho_ideal: 24, largo_bloque_m: 9.112, ancho_bloque_m: 27.216,
  separacion_este_oeste_m: 2.26, separacion_norte_sur_m: 0.95, area_util_m2: 6000, area_ocupada_m2: 0, capacidad: null,
  inversores: [], inversores_sugeridos: 1, advertencias: [], angulo_norte: 0, lado_menor_m: 1.134,
  paneles_por_orientacion: null,
  ediciones_manuales: 0, desactualizado: false, created_at: "2026-11-25T10:00:00Z", updated_at: "2026-11-25T10:00:00Z",
};

const campo = (nombre: string) => screen.getByLabelText(nombre) as HTMLInputElement;
const generar = () => act(async () => fireEvent.click(screen.getByRole("button", { name: "Generar layout" })));

describe("Paso 3: dos pasillos", () => {
  it("parten en 1 m, lo normal según Santi (17 de diciembre), y cada uno se envía con su nombre de la API", async () => {
    paso3();
    await screen.findByLabelText("Pasillo entre columnas (m)");
    expect(campo("Pasillo entre columnas (m)").value).toBe("1");
    expect(campo("Pasillo dentro de la columna (m)").value).toBe("1");

    fireEvent.change(campo("Pasillo entre columnas (m)"), { target: { value: "2,26" } });
    fireEvent.change(campo("Pasillo dentro de la columna (m)"), { target: { value: "0,95" } });
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({
      pasillo_este_oeste_m: 2.26,
      pasillo_norte_sur_m: 0.95,
    });
  });

  it("un layout guardado carga cada pasillo en su campo", async () => {
    vi.mocked(layout.obtenerLayout).mockResolvedValueOnce(LAYOUT as never);
    paso3();
    await screen.findByLabelText("Pasillo entre columnas (m)");
    await waitFor(() => expect(campo("Pasillo entre columnas (m)").value).toBe("2.26"));
    expect(campo("Pasillo dentro de la columna (m)").value).toBe("0.95");
    // Ya no se repiten en la tarjeta de bloques (revisión del 6 de diciembre): están en los campos
    expect(screen.queryByText("Pasillo entre columnas")).toBeNull();
  });

  it.each([
    ["Pasillo entre columnas (m)", "25", "Revisa el pasillo entre columnas: debe ser un número entre 0 y 20 m."],
    ["Pasillo dentro de la columna (m)", "-1", "Revisa el pasillo dentro de la columna: debe ser un número entre 0 y 20 m."],
    ["Pasillo dentro de la columna (m)", "", "Revisa el pasillo dentro de la columna: debe ser un número entre 0 y 20 m."],
  ])("%s = %j no genera y avisa", async (nombre, valor, mensaje) => {
    paso3();
    await screen.findByLabelText(nombre);
    fireEvent.change(campo(nombre), { target: { value: valor } });
    await generar();
    expect(layout.generarLayout).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(mensaje);
  });

  it("la ayuda de cada pasillo dice qué separa, sin puntos cardinales", async () => {
    paso3();
    const pasillos = (await screen.findByRole("group", { name: "Pasillos" })) as HTMLElement;
    expect(within(pasillos).getByText("De una columna de bloques a la siguiente")).toBeTruthy();
    expect(within(pasillos).getByText("Entre bloques de la misma columna")).toBeTruthy();
    expect(within(pasillos).queryByText(/Este-oeste|Norte-sur/)).toBeNull();
  });

  it("el pasillo de inversores parte en ninguno y se manda vacío", async () => {
    paso3();
    await screen.findByLabelText("Pasillo de inversores");
    expect((screen.getByLabelText("Pasillo de inversores") as HTMLSelectElement).value).toBe("");
    expect(campo("Ancho del pasillo de inversores (m)").disabled).toBe(true);
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ pasillo_inversores_cada: null, pasillo_inversores_m: 3 });
  });

  it("cada cuántas columnas va el pasillo de inversores y su ancho se envían", async () => {
    paso3();
    await screen.findByLabelText("Pasillo de inversores");
    fireEvent.change(screen.getByLabelText("Pasillo de inversores"), { target: { value: "2" } });
    expect(campo("Ancho del pasillo de inversores (m)").value).toBe("3");
    fireEvent.change(campo("Ancho del pasillo de inversores (m)"), { target: { value: "3,5" } });
    await generar();
    expect(vi.mocked(layout.generarLayout).mock.calls[0][1]).toMatchObject({ pasillo_inversores_cada: 2, pasillo_inversores_m: 3.5 });
  });

  it("un layout guardado con pasillo de inversores lo carga en sus campos", async () => {
    vi.mocked(layout.obtenerLayout).mockResolvedValueOnce({
      ...LAYOUT,
      parametros: { ...LAYOUT.parametros, pasillo_inversores_cada: 3, pasillo_inversores_m: 4 },
    } as never);
    paso3();
    await screen.findByLabelText("Pasillo de inversores");
    await waitFor(() => expect((screen.getByLabelText("Pasillo de inversores") as HTMLSelectElement).value).toBe("3"));
    expect(campo("Ancho del pasillo de inversores (m)").value).toBe("4");
  });

  it("un ancho de pasillo de inversores fuera de rango no genera y avisa", async () => {
    paso3();
    await screen.findByLabelText("Pasillo de inversores");
    fireEvent.change(screen.getByLabelText("Pasillo de inversores"), { target: { value: "2" } });
    fireEvent.change(campo("Ancho del pasillo de inversores (m)"), { target: { value: "25" } });
    await generar();
    expect(layout.generarLayout).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Revisa el ancho del pasillo de inversores: entre 1 y 20 m");
  });

  it.each([
    ["0", "1", "entre 1 y 20 m"],
    ["1,5", "2", "entre 2 y 20 m"],
  ])("un pasillo de inversores de %s m con el pasillo entre columnas de %s m no genera", async (ancho, columnas, rango) => {
    paso3();
    await screen.findByLabelText("Pasillo de inversores");
    fireEvent.change(campo("Pasillo entre columnas (m)"), { target: { value: columnas } });
    fireEvent.change(screen.getByLabelText("Pasillo de inversores"), { target: { value: "2" } });
    fireEvent.change(campo("Ancho del pasillo de inversores (m)"), { target: { value: ancho } });
    await generar();
    expect(layout.generarLayout).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(rango);
  });
});
