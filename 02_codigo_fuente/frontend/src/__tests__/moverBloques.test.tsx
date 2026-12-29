/**
 * Paso 3: mover y quitar bloques a mano en el Plano (pedido de Santi del
 * 17 de diciembre; el backend, PUT /layout/bloques, ya existía).
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { LayoutPage } from "@/pages/LayoutPage";
import * as layoutServicio from "@/services/layout";
import { validarBloques, verticesBloque } from "@/utils/edicionLayout";

import { montar } from "./utilidades";

vi.mock("@/services/proyectos", async () => {
  const { PROYECTO } = await import("./utilidades");
  return { obtenerProyecto: vi.fn(async () => ({ ...PROYECTO, latitud: null, longitud: null })), actualizarProyecto: vi.fn() };
});
vi.mock("@/services/equipo", () => ({
  obtenerEquipo: vi.fn(async () => ({
    proyecto_id: 5,
    panel: { marca: "A", modelo: "B", potencia_wp: 580, largo_mm: 2278, ancho_mm: 1134, voc_v: 52, vmp_v: 43 },
    angulo_montaje: 0,
    inversores: [{ marca: "H", modelo: "M", potencia_kw: 160, vmax_v: null, vmin_v: null, mppts: null, strings_por_mppt: null }],
    potencia_objetivo_kwp: null,
    calculos: { area_panel_m2: 2.58, separacion: null, strings: [null], sugerencia: null, advertencias: [] },
  })),
  guardarEquipo: vi.fn(),
  listarPanelesReferencia: vi.fn(async () => []),
}));
vi.mock("@/services/layout", () => ({ obtenerLayout: vi.fn(), generarLayout: vi.fn(), guardarBloques: vi.fn() }));
vi.mock("@/services/inversores", () => ({ listarInversores: vi.fn(async () => []) }));
vi.mock("@/services/terreno", async () => {
  const { TERRENO, rect } = await import("./utilidades");
  return { obtenerTerreno: vi.fn(async () => TERRENO(rect(100, 60))) };
});

const GEOMETRIA = { largo_m: 9.112, lado_menor_m: 1.134, separacion_ancho_m: 0, angulo_norte: 0 };
/** Bloque de L = 4 y A = 10 con la esquina suroeste en (x, y) */
const bloque = (x: number, y: number, inversor = 0) => ({
  vertices: verticesBloque({ clave: 0, origen: [x, y], paneles_ancho: 10 }, GEOMETRIA),
  paneles_largo: 4, paneles_ancho: 10, paneles: 40, proporcion: 0.83, en_proporcion: false, tipo: "A", inversor,
});
const LAYOUT = {
  proyecto_id: 5,
  parametros: { paneles_largo: 4, paneles_ancho: 10, pasillo_este_oeste_m: 1, pasillo_norte_sur_m: 1, tolerancia_proporcion: 0.2, capacidad_deseada_kwp: null, paneles_ancho_minimo: 10, orientacion_bloques: "mejor" },
  bloques: [bloque(10, 10), bloque(30, 10, 0)],
  tipos: [{ tipo: "A", paneles_largo: 4, paneles_ancho: 10, repeticiones: 2, paneles: 80, proporcion: 0.83, en_proporcion: false }],
  total_paneles: 80, potencia_kwp: 46.4, paneles_ancho_ideal: 10, largo_bloque_m: 9.112, ancho_bloque_m: 11.34,
  separacion_este_oeste_m: 1, separacion_norte_sur_m: 1, area_util_m2: 6000, area_ocupada_m2: 206, capacidad: null,
  inversores: [{ numero: 1, bloques: 2, paneles: 80 }], inversores_sugeridos: 1, advertencias: [], angulo_norte: 0, lado_menor_m: 1.134,
  separacion_paneles_ancho_m: 0, paneles_por_orientacion: null,
  ediciones_manuales: 0, desactualizado: false, created_at: "2026-12-20T10:00:00Z", updated_at: "2026-12-20T10:00:00Z",
};

beforeAll(() => {
  // jsdom no trae PointerEvent, DOMPoint ni la matriz de pantalla del SVG: pantalla = metros
  if (!("PointerEvent" in window)) {
    (window as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = class extends MouseEvent {
      pointerId = 1;
    } as never;
  }
  (globalThis as unknown as { DOMPoint: unknown }).DOMPoint = class {
    x: number;
    y: number;
    constructor(x: number, y: number) {
      this.x = x;
      this.y = y;
    }
    matrixTransform() {
      return { x: this.x, y: this.y };
    }
  };
  (SVGElement.prototype as unknown as { getScreenCTM: () => unknown }).getScreenCTM = () => ({ inverse: () => ({}) });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function abrirPlano() {
  vi.mocked(layoutServicio.obtenerLayout).mockResolvedValue(LAYOUT as never);
  montar(<LayoutPage />, "/generar/5/layout", ["/generar/:proyectoId/layout"]);
  fireEvent.click(await screen.findByRole("tab", { name: "Plano" }));
}

describe("Mover bloques a mano en el Plano", () => {
  it("arrastrar un bloque lo mueve y Guardar manda todos con su esquina suroeste e inversor", async () => {
    vi.mocked(layoutServicio.guardarBloques).mockResolvedValue({ ...LAYOUT, ediciones_manuales: 1 } as never);
    await abrirPlano();
    const guardar = () => screen.getByRole("button", { name: "Guardar bloques" }) as HTMLButtonElement;

    fireEvent.click(screen.getByRole("button", { name: "Mover bloques a mano" }));
    expect(guardar().disabled).toBe(true);

    const primero = screen.getByTestId("bloque-0") as unknown as SVGPolygonElement;
    fireEvent.pointerDown(primero, { clientX: 12, clientY: 12 });
    fireEvent.pointerMove(primero.ownerSVGElement!, { clientX: 17, clientY: 14 });
    fireEvent.pointerUp(primero.ownerSVGElement!);
    expect(guardar().disabled).toBe(false);

    await act(async () => fireEvent.click(guardar()));
    expect(layoutServicio.guardarBloques).toHaveBeenCalledWith(5, [
      { origen: [15, 12], paneles_ancho: 10, inversor: 0 },
      { origen: [30, 10], paneles_ancho: 10, inversor: 0 },
    ]);
    // Guardado: se sale del modo edición
    expect(await screen.findByRole("button", { name: "Mover bloques a mano" })).toBeTruthy();
  });

  it("un inversor se arrastra como un bloque y Guardar manda dónde quedó (Lenin, 23 de diciembre)", async () => {
    vi.mocked(layoutServicio.guardarBloques).mockResolvedValue({ ...LAYOUT, ubicacion_inversores: [{ inversor: 0, centro: [5, 5] }] } as never);
    await abrirPlano();
    // Sin pasillo de inversores no hay cajas hasta que se edita
    expect(screen.queryAllByTestId("inversor-en-pasillo")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Mover bloques a mano" }));
    expect(screen.getByText("Arrastra un bloque o un inversor para moverlo. Para sacar un bloque, elígelo y usa Quitar bloque.")).toBeTruthy();

    const caja = screen.getByTestId("inversor-en-pasillo") as unknown as SVGPolygonElement;
    fireEvent.pointerDown(caja, { clientX: 20, clientY: 20 });
    fireEvent.pointerMove(caja.ownerSVGElement!, { clientX: 23, clientY: 21 });
    fireEvent.pointerUp(caja.ownerSVGElement!);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Guardar bloques" })));
    const [, bloques, inversores] = vi.mocked(layoutServicio.guardarBloques).mock.calls[0];
    expect(bloques).toHaveLength(2);
    expect(inversores).toHaveLength(1);
    expect(inversores![0].inversor).toBe(0);
    // Sin pasillo, empezó al sur de sus bloques, bajo su centro (x 24,556), y se movió 3 m al este y 1 m al norte
    const [cx, cy] = inversores![0].centro;
    expect(cx).toBeCloseTo(27.556, 2);
    expect(cy).toBeGreaterThan(5);
    expect(cy).toBeLessThan(10);

    // Guardado: la caja queda donde la puso, aunque no haya pasillo
    const guardada = await screen.findByTestId("inversor-en-pasillo");
    expect(guardada.getAttribute("data-inversor")).toBe("0");
  });

  it("un inversor encima de un bloque sale en rojo y no deja guardar (revisión del #229)", async () => {
    await abrirPlano();
    fireEvent.click(screen.getByRole("button", { name: "Mover bloques a mano" }));
    const caja = screen.getByTestId("inversor-en-pasillo") as unknown as SVGPolygonElement;
    // Empieza al sur del primer bloque (10, 10); se sube 8 m y queda encima
    fireEvent.pointerDown(caja, { clientX: 20, clientY: 20 });
    fireEvent.pointerMove(caja.ownerSVGElement!, { clientX: 10, clientY: 26 });
    fireEvent.pointerUp(caja.ownerSVGElement!);

    expect(screen.getByTestId("inversor-en-pasillo").getAttribute("class")).toContain("fill-red-500/70");
    expect(screen.getByText(/un inversor queda encima de un bloque/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Guardar bloques" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("un bloque fuera del terreno o encima de otro sale en rojo y no deja guardar", async () => {
    await abrirPlano();
    fireEvent.click(screen.getByRole("button", { name: "Mover bloques a mano" }));
    const primero = screen.getByTestId("bloque-0") as unknown as SVGPolygonElement;
    fireEvent.pointerDown(primero, { clientX: 10, clientY: 10 });
    // Encima del segundo bloque
    fireEvent.pointerMove(primero.ownerSVGElement!, { clientX: 30, clientY: 10 });
    expect(screen.getByRole("status").textContent).toBe("Los bloques en rojo no se pueden guardar: se superpone con otro bloque.");
    expect((screen.getByRole("button", { name: "Guardar bloques" }) as HTMLButtonElement).disabled).toBe(true);
    expect(primero.getAttribute("class")).toContain("fill-red-500");
  });

  it("quitar un bloque y guardar manda solo los que quedan; el último no se puede quitar", async () => {
    vi.mocked(layoutServicio.guardarBloques).mockResolvedValue(LAYOUT as never);
    await abrirPlano();
    fireEvent.click(screen.getByRole("button", { name: "Mover bloques a mano" }));
    const quitar = () => screen.getByRole("button", { name: "Quitar bloque" }) as HTMLButtonElement;
    expect(quitar().disabled).toBe(true);

    fireEvent.pointerDown(screen.getByTestId("bloque-1"), { clientX: 31, clientY: 11 });
    fireEvent.click(quitar());
    expect(screen.queryByTestId("bloque-1")).toBeNull();

    fireEvent.pointerDown(screen.getByTestId("bloque-0"), { clientX: 11, clientY: 11 });
    expect(quitar().disabled).toBe(true);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Guardar bloques" })));
    expect(layoutServicio.guardarBloques).toHaveBeenCalledWith(5, [{ origen: [10, 10], paneles_ancho: 10, inversor: 0 }]);
  });

  it("Descartar vuelve a los bloques guardados, y mientras se edita no se cambia de pestaña", async () => {
    await abrirPlano();
    fireEvent.click(screen.getByRole("button", { name: "Mover bloques a mano" }));
    expect((screen.getByRole("tab", { name: "3D" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.pointerDown(screen.getByTestId("bloque-1"), { clientX: 31, clientY: 11 });
    fireEvent.click(screen.getByRole("button", { name: "Quitar bloque" }));
    fireEvent.click(screen.getByRole("button", { name: "Descartar" }));
    expect(screen.getByRole("button", { name: "Mover bloques a mano" })).toBeTruthy();
    expect(within(screen.getByRole("img", { name: "Plano del layout solar" })).getAllByText("A")).toHaveLength(2);
    expect(layoutServicio.guardarBloques).not.toHaveBeenCalled();
  });

  it("si el backend rechaza los bloques, muestra el motivo y sigue editando", async () => {
    vi.mocked(layoutServicio.guardarBloques).mockRejectedValue(
      new AxiosError("422", "ERR", undefined, undefined, {
        status: 422, statusText: "", data: { detail: "El bloque 1 se sale del terreno." }, headers: {}, config: { headers: new AxiosHeaders() },
      } as never),
    );
    await abrirPlano();
    fireEvent.click(screen.getByRole("button", { name: "Mover bloques a mano" }));
    fireEvent.pointerDown(screen.getByTestId("bloque-1"), { clientX: 31, clientY: 11 });
    fireEvent.click(screen.getByRole("button", { name: "Quitar bloque" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Guardar bloques" })));
    expect(await screen.findByText("El bloque 1 se sale del terreno.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Guardar bloques" })).toBeTruthy();
  });

  it("un layout desactualizado no ofrece mover bloques", async () => {
    vi.mocked(layoutServicio.obtenerLayout).mockResolvedValue({ ...LAYOUT, desactualizado: true } as never);
    montar(<LayoutPage />, "/generar/5/layout", ["/generar/:proyectoId/layout"]);
    fireEvent.click(await screen.findByRole("tab", { name: "Plano" }));
    expect(screen.queryByRole("button", { name: "Mover bloques a mano" })).toBeNull();
  });
});

describe("validarBloques (la misma regla del backend)", () => {
  const terreno: [number, number][] = [[0, 0], [100, 0], [100, 60], [0, 60]];
  const b = (clave: number, x: number, y: number) => ({ clave, origen: [x, y] as [number, number], paneles_ancho: 10 });

  it("dentro del terreno y separados: sin problemas", () => {
    expect(validarBloques([b(0, 10, 10), b(1, 30, 10)], GEOMETRIA, terreno, []).size).toBe(0);
  });

  it("fuera del terreno, sobre un camino o encima de otro", () => {
    const problemas = validarBloques([b(0, 95, 10), b(1, 30, 10), b(2, 32, 12), b(3, 60, 30)], GEOMETRIA, terreno, [
      [[58, 0], [62, 0], [62, 60], [58, 60]],
    ]);
    expect(problemas.get(0)).toBe("Se sale del terreno");
    expect(problemas.get(1)).toBe("Se superpone con otro bloque");
    expect(problemas.get(2)).toBe("Se superpone con otro bloque");
    expect(problemas.get(3)).toBe("Queda sobre un camino");
  });
});
