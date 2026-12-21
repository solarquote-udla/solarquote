/**
 * Condiciones de la proforma por cotización (acuerdo con Santi del 17 de
 * noviembre): reglas del formulario, formulario en la confirmación del
 * Paso 3 y condiciones en el detalle del historial.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CondicionesCotizacion } from "@/components/CondicionesCotizacion";
import { ConfirmacionPage } from "@/pages/ConfirmacionPage";
import * as condiciones from "@/services/condiciones";
import * as layout from "@/services/layout";
import type { CotizacionDetalle } from "@/types/api";
import {
  aCondiciones,
  desdeDefecto,
  erroresCondiciones,
  sumaPagos,
  type CondicionesPorDefecto,
  type FormularioCondiciones,
} from "@/utils/condiciones";

import { montar, rect, TERRENO } from "./utilidades";

vi.mock("@/services/condiciones", () => ({ obtenerCondicionesPorDefecto: vi.fn() }));
vi.mock("@/services/proyectos", async () => {
  const { PROYECTO: P } = await import("./utilidades");
  return { obtenerProyecto: vi.fn(async () => P) };
});
vi.mock("@/services/equipo", () => ({ obtenerEquipo: vi.fn(async () => null) }));
vi.mock("@/services/terreno", () => ({ obtenerTerreno: vi.fn() }));
vi.mock("@/services/layout", () => ({ obtenerLayout: vi.fn(), confirmarYCotizar: vi.fn() }));

const DEFECTO = {
  plazo_dias: 20,
  validez_dias: 15,
  garantia_anios: 10,
  logistica_monto: "2000.00",
  pagos: [
    { nombre: "Anticipo", porcentaje: "30.00" },
    { nombre: "Entrega", porcentaje: "40.00" },
    { nombre: "A 60 días de la entrega", porcentaje: "30.00" },
  ],
};

const formulario = (cambios: Partial<FormularioCondiciones> = {}): FormularioCondiciones => ({
  ...desdeDefecto(DEFECTO),
  ...cambios,
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("reglas del formulario de condiciones", () => {
  it("los valores de la configuración son válidos y se mandan como números", () => {
    const f = formulario();
    expect(f.pagos.map((t) => t.porcentaje)).toEqual(["30", "40", "30"]);
    expect(erroresCondiciones(f)).toEqual({});
    expect(aCondiciones(f)).toEqual({
      plazo_dias: 20,
      validez_dias: 15,
      garantia_anios: 10,
      logistica_monto: 2000,
      pagos: [
        { nombre: "Anticipo", porcentaje: 30 },
        { nombre: "Entrega", porcentaje: 40 },
        { nombre: "A 60 días de la entrega", porcentaje: 30 },
      ],
    });
  });

  it("la logística es un monto desde 0, con hasta dos decimales (depende del lugar de entrega)", () => {
    expect(erroresCondiciones(formulario({ logistica: "0" })).logistica).toBeUndefined();
    expect(erroresCondiciones(formulario({ logistica: "2600,50" })).logistica).toBeUndefined();
    expect(erroresCondiciones(formulario({ logistica: "" })).logistica).toBe("Ingresa el monto (0 si no se cobra).");
    expect(erroresCondiciones(formulario({ logistica: "-5" })).logistica).toBe("Debe ser un monto desde 0.");
    expect(erroresCondiciones(formulario({ logistica: "1.234" })).logistica).toBe("Hasta dos decimales.");
  });

  it("un backend sin el campo deja la logística en 0", () => {
    const anterior: CondicionesPorDefecto = { ...DEFECTO };
    delete anterior.logistica_monto;
    expect(desdeDefecto(anterior).logistica).toBe("0");
  });

  it("plazo, validez y garantía son enteros mayores que cero", () => {
    const errores = erroresCondiciones(formulario({ plazo: "", validez: "2.5", garantia: "0" }));
    expect(errores.plazo).toBe("Ingresa el plazo en días.");
    expect(errores.validez).toBe("Debe ser un número entero entre 1 y 30.");
    expect(errores.garantia).toBe("Debe ser un número entero entre 1 y 25.");
  });

  it("plazo, validez y garantía tienen máximo y no aceptan negativos (revisión del 9 de diciembre)", () => {
    const fuera = erroresCondiciones(formulario({ plazo: "450", validez: "-5", garantia: "26" }));
    expect(fuera.plazo).toBe("Debe ser un número entero entre 1 y 365.");
    expect(fuera.validez).toBe("Debe ser un número entero entre 1 y 30.");
    expect(fuera.garantia).toBe("Debe ser un número entero entre 1 y 25.");
    const limite = erroresCondiciones(formulario({ plazo: "365", validez: "30", garantia: "25" }));
    expect([limite.plazo, limite.validez, limite.garantia]).toEqual([undefined, undefined, undefined]);
  });

  it("cada tramo necesita etapa y un porcentaje de 0 a 100 con hasta dos decimales", () => {
    const errores = erroresCondiciones(
      formulario({
        pagos: [
          { nombre: "", porcentaje: "50" },
          { nombre: "Entrega", porcentaje: "0" },
          { nombre: "Saldo", porcentaje: "33.333" },
        ],
      }),
    );
    expect(errores["pagos.0.nombre"]).toBe("Escribe la etapa.");
    expect(errores["pagos.1.porcentaje"]).toBe("Entre 0 y 100.");
    expect(errores["pagos.2.porcentaje"]).toBe("Hasta dos decimales.");
  });

  it("los tramos deben sumar 100, también con decimales y coma", () => {
    expect(erroresCondiciones(formulario({ pagos: [{ nombre: "Anticipo", porcentaje: "40" }, { nombre: "Entrega", porcentaje: "50" }] })).pagos).toBe(
      "Los porcentajes deben sumar 100 (ahora suman 90).",
    );
    const tercios = formulario({
      pagos: [
        { nombre: "A", porcentaje: "33,33" },
        { nombre: "B", porcentaje: "33.33" },
        { nombre: "C", porcentaje: "33.34" },
      ],
    });
    expect(sumaPagos(tercios)).toBe(100);
    expect(erroresCondiciones(tercios)).toEqual({});
  });
});

describe("Confirmación del Paso 3 con las condiciones", () => {
  const LAYOUT = {
    proyecto_id: 5,
    parametros: { tolerancia_proporcion: 0.2 },
    bloques: [],
    tipos: [{ tipo: "A", paneles_largo: 4, paneles_ancho: 12, repeticiones: 2, paneles: 96, proporcion: 3, en_proporcion: true }],
    total_paneles: 96,
    potencia_kwp: 62.4,
    inversores: [],
    desactualizado: false,
  };

  beforeEach(async () => {
    const terreno = await import("@/services/terreno");
    vi.mocked(terreno.obtenerTerreno).mockResolvedValue(TERRENO(rect(100, 60)) as never);
    vi.mocked(layout.obtenerLayout).mockResolvedValue(LAYOUT as never);
    vi.mocked(layout.confirmarYCotizar).mockResolvedValue({ id: 12, numero_proforma: "CT-1-2026", total: "1.00" } as never);
  });

  async function abrir() {
    montar(<ConfirmacionPage />, "/generar/5/confirmacion", ["/generar/:proyectoId/confirmacion"]);
    return screen.findByRole("region", { name: "Condiciones de la proforma" });
  }
  const confirmar = () => screen.getByText("Confirmar y generar cotización") as HTMLButtonElement;
  const tramos = (seccion: HTMLElement) =>
    within(within(seccion).getByRole("list", { name: "Pagos" }))
      .getAllByRole("listitem")
      .map((li) => Array.from(li.querySelectorAll("input")).map((i) => i.value));

  it("parte de la configuración, sin botones de formas de pago armadas, y manda lo escrito al confirmar", async () => {
    vi.mocked(condiciones.obtenerCondicionesPorDefecto).mockResolvedValue(DEFECTO);
    const seccion = await abrir();
    expect((within(seccion).getByLabelText(/^Plazo/) as HTMLInputElement).value).toBe("20");
    expect(tramos(seccion)).toHaveLength(3);
    for (const boton of ["40 / 60", "30 / 25 / 25 / 20", "Configuración"]) {
      expect(within(seccion).queryByRole("button", { name: boton })).toBeNull();
    }

    // 40 / 60 a mano: se quita el tercer pago y se corrigen los otros dos
    fireEvent.click(within(seccion).getByRole("button", { name: "Quitar el pago 3" }));
    const [primero, segundo] = within(seccion).getAllByRole("listitem");
    const [, porcentaje1] = Array.from(primero.querySelectorAll("input"));
    const [etapa2, porcentaje2] = Array.from(segundo.querySelectorAll("input"));
    fireEvent.change(porcentaje1, { target: { value: "40" } });
    fireEvent.change(etapa2, { target: { value: "Entrega total" } });
    fireEvent.change(porcentaje2, { target: { value: "60" } });
    fireEvent.change(within(seccion).getByLabelText(/^Validez/), { target: { value: "2" } });
    expect((within(seccion).getByLabelText(/^Logística/) as HTMLInputElement).value).toBe("2000");
    fireEvent.change(within(seccion).getByLabelText(/^Logística/), { target: { value: "200" } });
    expect(tramos(seccion)).toEqual([
      ["Anticipo", "40"],
      ["Entrega total", "60"],
    ]);
    expect(screen.getByTestId("suma-pagos").textContent).toBe("Suma: 100 %");

    await act(async () => fireEvent.click(confirmar()));
    expect(layout.confirmarYCotizar).toHaveBeenCalledWith(5, {
      acepta_fuera_de_proporcion: false,
      condiciones: {
        plazo_dias: 20,
        validez_dias: 2,
        garantia_anios: 10,
        logistica_monto: 200,
        pagos: [
          { nombre: "Anticipo", porcentaje: 40 },
          { nombre: "Entrega total", porcentaje: 60 },
        ],
      },
    });
  });

  it("la logística va primero, sin textos de ayuda ni aviso en 0, y en 0 se puede confirmar", async () => {
    vi.mocked(condiciones.obtenerCondicionesPorDefecto).mockResolvedValue(DEFECTO);
    const seccion = await abrir();
    const campos = within(seccion).getAllByRole("textbox") as HTMLInputElement[];
    expect(campos[0]).toBe(within(seccion).getByLabelText(/^Logística/));
    expect(within(seccion).queryByText(/Cambia cuando la obra es fuera de Ibarra|Se suma al subtotal/)).toBeNull();

    fireEvent.change(within(seccion).getByLabelText(/^Logística/), { target: { value: "0" } });
    expect(within(seccion).queryByText(/Logística en 0 USD/)).toBeNull();
    expect(confirmar().disabled).toBe(false);
    // El texto del precio por Wp ya no está en la confirmación (revisión del 1 de diciembre)
    expect(screen.queryByText(/El precio por Wp se calcula al emitir/)).toBeNull();
  });

  it("si los tramos no suman 100 no deja confirmar y lo dice", async () => {
    vi.mocked(condiciones.obtenerCondicionesPorDefecto).mockResolvedValue(DEFECTO);
    const seccion = await abrir();

    fireEvent.click(within(seccion).getByRole("button", { name: "Quitar el pago 3" }));
    expect(within(seccion).getByText("Los porcentajes deben sumar 100 (ahora suman 70).")).toBeTruthy();
    expect(confirmar().disabled).toBe(true);
    expect(screen.getByText("Revisa las condiciones de la proforma.")).toBeTruthy();

    fireEvent.click(within(seccion).getByRole("button", { name: "+ Agregar pago" }));
    const nuevo = within(seccion).getAllByRole("listitem")[2];
    const [etapa, porcentaje] = Array.from(nuevo.querySelectorAll("input"));
    fireEvent.change(etapa, { target: { value: "Saldo" } });
    fireEvent.change(porcentaje, { target: { value: "30" } });
    expect(confirmar().disabled).toBe(false);
  });

  it("si no se cargan las condiciones, confirma con las de la configuración", async () => {
    vi.mocked(condiciones.obtenerCondicionesPorDefecto).mockRejectedValue(new Error("red"));
    montar(<ConfirmacionPage />, "/generar/5/confirmacion", ["/generar/:proyectoId/confirmacion"]);
    expect(await screen.findByText(/se usarán las de la configuración/)).toBeTruthy();

    await act(async () => fireEvent.click(confirmar()));
    await waitFor(() =>
      expect(layout.confirmarYCotizar).toHaveBeenCalledWith(5, { acepta_fuera_de_proporcion: false, condiciones: undefined }),
    );
  });
});

describe("Condiciones en el detalle de la cotización", () => {
  const COTIZACION = {
    subtotal: "34639.35",
    iva_porcentaje: "15.00",
    iva_monto: "5195.90",
    total: "39835.25",
    plazo_dias: 25,
    validez_dias: 2,
    garantia_anios: 10,
    precio_wp: "0.0390",
    pagos: [
      { nombre: "Anticipo", porcentaje: "40.00" },
      { nombre: "Entrega total", porcentaje: "60.00" },
    ],
  } as unknown as CotizacionDetalle;

  it("muestra plazo, validez, garantía, precio por Wp y los pagos, que cierran con el mismo total de la proforma", () => {
    render(<CondicionesCotizacion cotizacion={COTIZACION} />);

    expect(screen.getByText("25 días")).toBeTruthy();
    expect(screen.getByText("2 días")).toBeTruthy();
    expect(screen.getByText("10 años")).toBeTruthy();
    expect(screen.getByText("$ 0,0390 USD/Wp")).toBeTruthy();
    expect(screen.getByText("$ 13.855,74")).toBeTruthy();
    expect(screen.getByText("$ 20.783,61")).toBeTruthy();
    expect(screen.getByText("$ 34.639,35")).toBeTruthy();
    // Revisión del 16 de diciembre: abajo cierra con el mismo total de arriba
    expect(screen.getByText("Forma de pago")).toBeTruthy();
    expect(screen.queryByText("Forma de pago y valores sin IVA")).toBeNull();
    expect(screen.getByText("IVA 15 %")).toBeTruthy();
    expect(screen.getByText("$ 5.195,90")).toBeTruthy();
    expect(screen.getByText("Total con IVA")).toBeTruthy();
    expect(screen.getByText("$ 39.835,25")).toBeTruthy();
  });

  it("una cotización anterior a las condiciones lo explica", () => {
    render(
      <CondicionesCotizacion
        cotizacion={{ ...COTIZACION, plazo_dias: null, validez_dias: null, garantia_anios: null, precio_wp: null, pagos: [] }}
      />,
    );
    expect(screen.getByText(/se emitió antes de que el sistema guardara las condiciones/)).toBeTruthy();
  });
});
