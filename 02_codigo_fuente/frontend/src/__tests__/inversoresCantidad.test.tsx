/**
 * Revisión del 13 de diciembre (Anita): la cantidad de inversores sale
 * sola, sin el botón «Usar N inversores», y el resumen se actualiza al
 * cambiar de inversor (por ejemplo, al de 460 kW).
 */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EquipoPage } from "@/pages/EquipoPage";
import * as equipo from "@/services/equipo";

import { montar } from "./utilidades";

vi.mock("@/services/proyectos", async () => {
  const { PROYECTO } = await import("./utilidades");
  return { obtenerProyecto: vi.fn(async () => PROYECTO), actualizarProyecto: vi.fn() };
});
vi.mock("@/services/equipo", () => ({ obtenerEquipo: vi.fn(async () => null), guardarEquipo: vi.fn() }));
vi.mock("@/services/paneles", () => ({ listarPaneles: vi.fn(async () => []) }));
vi.mock("@/services/terreno", () => ({ obtenerTerreno: vi.fn(async () => null) }));
vi.mock("@/services/inversores", () => ({
  listarInversores: vi.fn(async () => [
    { id: 1, marca: "Huawei", modelo: "SUN2000-330KTL-H1", potencia_kw: 300, vmax_v: 1500, vmin_v: 500, mppts: 6, strings_por_mppt: 4, activo: true },
    { id: 2, marca: "Huawei", modelo: "SUN2000-506KTL-H1", potencia_kw: 460, vmax_v: 1500, vmin_v: 500, mppts: 6, strings_por_mppt: 6, activo: true },
  ]),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const escribir = (el: HTMLElement, v: string) => fireEvent.change(el, { target: { value: v } });
const tarjetas = () => screen.queryAllByRole("listitem", { name: /^Inversor \d+$/ });
const tarjeta = (n: number) => screen.getByRole("listitem", { name: `Inversor ${n}` });
const resumen = () => screen.getByLabelText("Resumen de inversores").textContent ?? "";

async function paso2() {
  montar(<EquipoPage />, "/generar/5/equipo", ["/generar/:proyectoId/equipo"]);
  await screen.findByText("Panel solar");
  await within(tarjeta(1)).findByRole("combobox");
}

/** 1.092 kWp con paneles LONGi de 650 Wp: 1.680 paneles, como la proforma de HEXtructure. */
function llenarPanel() {
  const panel = screen.getByRole("heading", { name: "Panel solar" }).closest("section") as HTMLElement;
  escribir(screen.getByLabelText(/^Potencia objetivo/), "1092");
  escribir(within(panel).getByLabelText(/^Marca/), "LONGi");
  escribir(within(panel).getByLabelText(/^Modelo/), "Hi-MO X10");
  escribir(within(panel).getByLabelText(/^Potencia\(Wp\)/), "650");
  escribir(within(panel).getByLabelText(/^Largo/), "2382");
  escribir(within(panel).getByLabelText(/^Ancho/), "1134");
  escribir(within(panel).getByLabelText(/^Voc/), "53,9");
  escribir(within(panel).getByLabelText(/^Vmp/), "44,56");
}

const elegir = (n: number, id: string) => fireEvent.change(within(tarjeta(n)).getByRole("combobox"), { target: { value: id } });

describe("Paso 2: la cantidad de inversores sale sola", () => {
  it("al elegir el inversor de 300 kW pone 3 y al cambiar al de 460 kW deja 2, con el resumen al día", async () => {
    await paso2();
    llenarPanel();

    elegir(1, "1");
    // 1.092 ÷ (300 × 1,3) = 2,8 → 3
    expect(tarjetas()).toHaveLength(3);
    expect(resumen()).toContain("Los 3 inversores cubren la potencia de los paneles.");
    expect(resumen()).toContain("Inversores: 3 × 300 kW = 900 kW");
    expect(resumen()).toContain("1.092 ÷ 900 = 1,21");
    expect(screen.queryByText(/^Usar \d+ inversores$/)).toBeNull();

    elegir(1, "2");
    // 1.092 ÷ (460 × 1,3) = 1,83 → 2
    expect(tarjetas()).toHaveLength(2);
    expect(resumen()).toContain("Los 2 inversores cubren la potencia de los paneles.");
    expect(resumen()).toContain("Inversores: 2 × 460 kW = 920 kW");
    expect(resumen()).toContain("1.092 ÷ 920 = 1,19");
    expect(screen.getByText(/^Relación paneles/).getAttribute("data-fuera-de-rango")).toBeNull();
    // Las copias son del mismo modelo y quedan bloqueadas como el Inversor 1
    const potencia2 = within(tarjeta(2)).getByLabelText(/^Potencia\(kW\)/) as HTMLInputElement;
    expect([potencia2.value, potencia2.disabled]).toEqual(["460", true]);
  });

  it("no muestra errores en rojo antes de tiempo", async () => {
    await paso2();
    llenarPanel();
    elegir(1, "1");
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
  });

  it("con ingreso manual, la cantidad se calcula al salir del campo, no en cada tecla", async () => {
    await paso2();
    llenarPanel();
    const campos = () => within(tarjeta(1)).getAllByRole("textbox") as HTMLInputElement[];
    escribir(campos()[0], "Huawei");
    escribir(campos()[1], "SUN2000-506KTL-H1");
    escribir(campos()[2], "4");
    expect(tarjetas()).toHaveLength(1);
    escribir(campos()[2], "460");
    fireEvent.blur(campos()[2]);
    expect(tarjetas()).toHaveLength(2);
    expect((within(tarjeta(2)).getByLabelText(/^Potencia\(kW\)/) as HTMLInputElement).value).toBe("460");
  });

  it("si el usuario agrega un inversor, la cantidad ya no cambia sola", async () => {
    await paso2();
    llenarPanel();
    elegir(1, "2");
    expect(tarjetas()).toHaveLength(2);
    // Sin el texto que explicaba la cantidad (revisión del 14 de diciembre)
    expect(screen.queryByText(/^La cantidad sale de la potencia objetivo/)).toBeNull();

    fireEvent.click(screen.getByText("+ Agregar"));
    expect(tarjetas()).toHaveLength(3);
    elegir(1, "1");
    expect(tarjetas()).toHaveLength(3);
  });

  it("con más inversores de los necesarios, el título dice cuántos bastan y la relación va en rojo", async () => {
    const inversor = { marca: "Huawei", modelo: "SUN2000-506KTL-H1", potencia_kw: 460, vmax_v: 1500, vmin_v: 500, mppts: 6, strings_por_mppt: 6 };
    vi.mocked(equipo.obtenerEquipo).mockResolvedValueOnce({
      proyecto_id: 5,
      panel: { marca: "LONGi", modelo: "Hi-MO X10", potencia_wp: 650, largo_mm: 2382, ancho_mm: 1134, voc_v: 53.9, vmp_v: 44.56 },
      angulo_montaje: 7.5,
      inversores: [inversor, inversor, inversor],
      potencia_objetivo_kwp: 1092,
      calculos: { area_panel_m2: 2.7, strings: [null, null, null], inversores: null, ocupacion: null, advertencias: [] },
    } as never);
    await paso2();
    // 1.092 ÷ 1.380 = 0,79: con 2 de 460 kW basta
    expect(resumen()).toContain("Con 2 inversores de 460 kW es suficiente.");
    expect(screen.getByText(/^Relación paneles/).className).toContain("text-red-700");
    // Al abrir un proyecto guardado no se cambia nada solo
    expect(tarjetas()).toHaveLength(3);
  });
});
