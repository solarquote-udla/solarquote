/**
 * Varios inversores (PR B): Paso 2 con una tarjeta por inversor y la
 * sugerencia con su cuenta; Paso 3 con una tarjeta simple de inversores
 * (revisión del 2 de diciembre: sin reparto por bloque ni strings).
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { hayCambiosPendientes } from "@/hooks/useCambiosSinGuardar";
import { EquipoPage } from "@/pages/EquipoPage";
import { LayoutPage } from "@/pages/LayoutPage";
import * as equipo from "@/services/equipo";
import * as layout from "@/services/layout";
import * as terreno from "@/services/terreno";
import { analizarInversores, ocupacionTerreno, panelesParaPotencia } from "@/utils/inversores";

import { montar, rect, TERRENO } from "./utilidades";

vi.mock("@/services/proyectos", async () => {
  const { PROYECTO } = await import("./utilidades");
  return { obtenerProyecto: vi.fn(async () => PROYECTO), actualizarProyecto: vi.fn() };
});
vi.mock("@/services/equipo", () => ({
  obtenerEquipo: vi.fn(async () => null),
  guardarEquipo: vi.fn(),
  listarPanelesReferencia: vi.fn(async () => []),
}));
vi.mock("@/services/inversores", () => ({
  listarInversores: vi.fn(async () => [
    { id: 3, marca: "Huawei", modelo: "SUN2000-150K", potencia_kw: 150, vmax_v: 1100, vmin_v: 200, mppts: 6, strings_por_mppt: 2, activo: true },
  ]),
}));
vi.mock("@/services/layout", () => ({
  obtenerLayout: vi.fn(async () => null),
  generarLayout: vi.fn(),
}));
vi.mock("@/services/terreno", async () => {
  const { TERRENO, rect } = await import("./utilidades");
  return { obtenerTerreno: vi.fn(async () => TERRENO(rect(100, 100))) };
});

const INVERSOR = { marca: "Huawei", modelo: "SUN2000", potencia_kw: 160, vmax_v: null, vmin_v: null, mppts: null, strings_por_mppt: null };

const CONFIG = (cantidad = 1) => ({
  proyecto_id: 5,
  panel: { marca: "A", modelo: "B", potencia_wp: 580, largo_mm: 2278, ancho_mm: 1134, voc_v: 52, vmp_v: 43 },
  angulo_montaje: 15,
  inversores: Array.from({ length: cantidad }, () => INVERSOR),
  potencia_objetivo_kwp: null,
  calculos: { area_panel_m2: 2.58, strings: Array(cantidad).fill(null), inversores: null, ocupacion: null, advertencias: [] },
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const paso2 = () => montar(<EquipoPage />, "/generar/5/equipo", ["/generar/:proyectoId/equipo"]);
const paso3 = () => montar(<LayoutPage />, "/generar/5/layout", ["/generar/:proyectoId/layout"]);

const tarjeta = (n: number) => screen.getByLabelText(`Inversor ${n}`);
const camposDe = (n: number) => within(tarjeta(n)).getAllByRole("textbox");
const escribir = (campo: HTMLElement, valor: string) => fireEvent.change(campo, { target: { value: valor } });

/** Potencia objetivo (va primero, aparte de los inversores) y panel (7 campos; el ángulo ya viene en 7,5), en el orden de la pantalla. */
function llenarPanel(objetivo = "") {
  const textos = screen.getAllByRole("textbox");
  [objetivo, "A", "B", "550", "2278", "1134", "52", "43"].forEach((v, i) => escribir(textos[i], v));
}

function llenarInversor(n: number, marca = "Huawei", modelo = "SUN2000", potencia = "160") {
  const [m, mo, p] = camposDe(n);
  escribir(m, marca);
  escribir(mo, modelo);
  escribir(p, potencia);
}

describe("Análisis de inversores (mismas cuentas que el backend)", () => {
  const SUN2000_330 = { potenciaKw: 300, vmaxV: 1500, vminV: 500, mppts: 6, stringsPorMppt: 4 };

  it("el caso de Anita: 6 × 300 kW para 1.500 kWp deja reserva, y se sugieren 4", () => {
    const paneles = panelesParaPotencia(1500, 720);
    expect(paneles).toBe(2084);
    const a = analizarInversores(paneles, 720, Array(6).fill(SUN2000_330), 49.6, 41.3);
    expect(a?.estado).toBe("reserva");
    expect(a?.relacion).toBeCloseTo(0.834, 3);
    // 6 MPPT × 4 strings × floor(1500 / 49,6) = 720 paneles por inversor
    expect(a?.admiteModelo).toBe(720);
    expect(a?.porPotencia).toBeCloseTo(3.847, 3);
    expect(a?.sugeridos).toBe(4);
  });

  it("con pocos inversores los paneles recortan y faltan entradas", () => {
    const a = analizarInversores(2084, 720, [SUN2000_330], 49.6, 41.3);
    expect(a?.estado).toBe("recorte");
    expect(a?.admitidos).toBe(720);
  });

  it("sin datos eléctricos sugiere solo por potencia; sin paneles no hay análisis", () => {
    expect(analizarInversores(2084, 720, [{ potenciaKw: 300 }])?.porEntradas).toBeNull();
    expect(analizarInversores(0, 720, [{ potenciaKw: 300 }])).toBeNull();
  });

  it("ocupación: 2.084 paneles no caben en 3.536 m²; entran como máximo 1.138", () => {
    const o = ocupacionTerreno(2084, 2384, 1303, 3536);
    expect(o?.cabe).toBe(false);
    expect(o?.areaPanelesM2).toBeCloseTo(6473.64, 2);
    expect(o?.maximoPaneles).toBe(1138);
  });
});

describe("Paso 2: varios inversores", () => {
  it("el resumen dice si los inversores alcanzan y 'Usar 2 inversores' agrega uno copiando el anterior", async () => {
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1);

    // 316 kWp ÷ 550 Wp = 575 paneles (316,25 kWp) para 160 kW: relación 1,98; se necesitan 2
    const caja = screen.getByLabelText("Resumen de inversores");
    expect(caja.textContent).toContain("Hacen falta 2 inversores de 160 kW.");
    expect(caja.textContent).toContain("Paneles: 316,3 kWp · Inversores: 1 × 160 kW = 160 kW");
    expect(caja.textContent).toContain("Relación paneles / inversores (DC/AC): 316,3 ÷ 160 = 1,98. Lo normal es entre 1 y 1,3.");
    // Solo lo esencial (revisión del 6 de diciembre): sin el motivo, el porqué ni la nota de referencia
    expect(caja.textContent).not.toMatch(/Por potencia|Por conexiones|horas de más sol|Es una referencia|MPPT|strings/);
    fireEvent.click(screen.getByText("Usar 2 inversores"));

    const [marca, modelo, potencia] = camposDe(2);
    expect([(marca as HTMLInputElement).value, (modelo as HTMLInputElement).value, (potencia as HTMLInputElement).value]).toEqual([
      "Huawei",
      "SUN2000",
      "160",
    ]);
    expect(screen.queryByText("Usar 2 inversores")).toBeNull();
    // 316,3 kWp para 320 kW: los inversores sobran un poco
    const ahora = screen.getByLabelText("Resumen de inversores");
    // 316,3 ÷ 320 = 0,99: cubren, con capacidad de sobra
    expect(ahora.textContent).toContain("Los 2 inversores cubren la potencia, pero les sobra capacidad.");
    expect(ahora.textContent).not.toMatch(/Está dentro de lo normal|más capacidad de la necesaria|Es una referencia/);
    // Mitad para cada uno, con "unos" y no "~" (revisión del 16 de diciembre); 288 + 287 = 575, los del proyecto
    expect(within(tarjeta(1)).getByText("unos 288 paneles")).toBeTruthy();
    expect(within(tarjeta(2)).getByText("unos 287 paneles")).toBeTruthy();
    expect(screen.queryByText(/~\d+ paneles/)).toBeNull();
  });

  it.each([
    // 575 paneles de 2,58 m² ocupan 1.485 m²
    [2000, "Hay espacio suficiente. Los 575 paneles ocupan 1.485 m² y el terreno tiene 2.000 m² útiles."],
    [1700, "Hay espacio suficiente. Los 575 paneles ocupan 1.485 m² y el terreno tiene 1.700 m² útiles."],
  ])("con %d m² útiles, «Espacio en el terreno» lo dice sin fórmulas ni porcentaje", async (area, texto) => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValueOnce({
      ...TERRENO(rect(100, 100)),
      areas: { area_bruta: area, area_caminos: 0, area_util: area },
    } as never);
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    const seccion = screen.getByLabelText("Paneles en el terreno");
    expect(within(seccion).getByText(texto)).toBeTruthy();
    expect(seccion.textContent).not.toMatch(/%|=/);
  });

  it("si no caben, dice hasta cuántos paneles caben, sin kWp", async () => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValueOnce({
      ...TERRENO(rect(100, 100)),
      areas: { area_bruta: 1000, area_caminos: 0, area_util: 1000 },
    } as never);
    paso2();
    await screen.findByText("Panel solar");
    // 330 kWp ÷ 550 Wp = 600 paneles × 2,583 m² = 1.550 m²; en 1.000 m² entran 387
    llenarPanel("330");
    const alerta = within(screen.getByLabelText("Paneles en el terreno")).getByRole("alert");
    expect(alerta.textContent).toBe(
      "No hay espacio suficiente. Los 600 paneles necesitan 1.550 m² y el terreno tiene 1.000 m² útiles. Caben hasta 387 paneles.",
    );
  });

  it("si hacen falta más de 50 inversores, no ofrece usarlos y dice por qué", async () => {
    paso2();
    await screen.findByText("Panel solar");
    // 20.000 kWp con inversores de 160 kW: 20.000 ÷ (160 × 1,3) = 96,2 → 97
    llenarPanel("20000");
    llenarInversor(1);
    const caja = screen.getByLabelText("Resumen de inversores");
    expect(caja.textContent).toContain("Hacen falta 97 inversores de 160 kW.");
    expect(screen.queryByText(/^Usar \d+ inversores$/)).toBeNull();
    expect(within(caja).getByText("Harían falta más de 50 inversores, que es el máximo. Elige un modelo de más potencia.")).toBeTruthy();
  });

  it("el aviso para quitar un inversor se cierra con Escape sin quitarlo", async () => {
    paso2();
    await screen.findByText("Panel solar");
    llenarInversor(1);
    fireEvent.click(screen.getByText("+ Agregar"));
    fireEvent.click(screen.getByLabelText("Quitar inversor 2"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByLabelText("Inversor 2")).toBeTruthy();
  });

  it("el inversor es obligatorio: sin sus datos no se guarda", async () => {
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    await act(async () => fireEvent.click(screen.getByText("Guardar y calcular")));
    expect(equipo.guardarEquipo).not.toHaveBeenCalled();
    expect(screen.getByText("INVERSORES CONFIGURADOS")).toBeTruthy();
  });

  it("el ángulo de montaje viene en 7,5° y se puede cambiar, con validación", async () => {
    vi.mocked(equipo.guardarEquipo).mockResolvedValue(CONFIG(1) as never);
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1);
    const angulo = screen.getByLabelText("Ángulo de montaje") as HTMLInputElement;
    expect(angulo.value).toBe("7.5");
    fireEvent.change(angulo, { target: { value: "60" } });
    await act(async () => fireEvent.click(screen.getByText("Guardar y calcular")));
    expect(equipo.guardarEquipo).not.toHaveBeenCalled();
    fireEvent.change(angulo, { target: { value: "10" } });
    await act(async () => fireEvent.click(screen.getByText("Guardar y calcular")));
    expect(vi.mocked(equipo.guardarEquipo).mock.calls[0][1].angulo_montaje).toBe(10);
  });

  it("con los datos eléctricos, dice de dónde salen los paneles por string y cuenta las conexiones", async () => {
    vi.mocked(equipo.obtenerEquipo).mockResolvedValueOnce({
      ...CONFIG(1),
      inversores: [{ ...INVERSOR, vmax_v: 1100, vmin_v: 200, mppts: 6, strings_por_mppt: 2 }],
      potencia_objetivo_kwp: 316,
      calculos: { ...CONFIG(1).calculos, strings: [{ compatible: true, paneles_min: 5, paneles_max: 21, motivo: null }] },
    } as never);
    paso2();
    await screen.findByText("Panel solar");
    // 200 V ÷ 43 V = 4,65 (hacia arriba, 5) y 1.100 V ÷ 52 V = 21,15 (hacia abajo, 21)
    expect(
      await screen.findByText(
        "Cada string lleva de 5 a 21 paneles. Mínimo: 200 V ÷ 43 V = 4,65, hacia arriba. Máximo: 1.100 V ÷ 52 V = 21,15, hacia abajo.",
      ),
    ).toBeTruthy();
    // 316 kWp ÷ 580 Wp = 545 paneles. Por potencia harían falta 2; por conexiones,
    // cada inversor recibe 6 × 2 × 21 = 252 y 545 ÷ 252 = 2,2 → 3: el título dice 3
    const caja = screen.getByLabelText("Resumen de inversores");
    expect(caja.textContent).toContain("Hacen falta 3 inversores de 160 kW.");
  });

  it("un inversor que no sirve para el panel lo dice con el motivo del backend", async () => {
    vi.mocked(equipo.obtenerEquipo).mockResolvedValueOnce({
      ...CONFIG(1),
      calculos: { ...CONFIG(1).calculos, strings: [{ compatible: false, paneles_min: null, paneles_max: null, motivo: "Se necesitan al menos 3 paneles." }] },
    } as never);
    paso2();
    expect(await screen.findByText("No sirve para este panel. Se necesitan al menos 3 paneles.")).toBeTruthy();
  });

  it("sin inversores con potencia no hay texto de ayuda, y antes de guardar se invita a guardar arriba del botón, dentro de Inversores", async () => {
    paso2();
    await screen.findByText("Panel solar");
    expect(screen.queryByText(/se revisa si los inversores alcanzan/)).toBeNull();
    const aviso = screen.getByText("Guarda los datos para ver cuántos paneles se conectan en cada string del inversor.");
    const boton = screen.getByText("Guardar y calcular");
    expect(aviso.closest("section")).toBe(boton.closest("section"));
    expect(aviso.compareDocumentPosition(boton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("después de guardar, el aviso de los strings ya no aparece", async () => {
    vi.mocked(equipo.obtenerEquipo).mockResolvedValueOnce(CONFIG(1) as never);
    paso2();
    await screen.findByLabelText("Inversor 1");
    expect(screen.queryByText(/Guarda los datos para ver cuántos paneles/)).toBeNull();
  });

  it("los datos eléctricos van sin título ni ayuda: salen de la ficha del inversor", async () => {
    paso2();
    await screen.findByText("Panel solar");
    expect(screen.queryByText(/Datos eléctricos/)).toBeNull();
    expect(screen.queryByText(/Con los voltajes se calcula/)).toBeNull();
    expect(within(tarjeta(1)).getByLabelText(/^Voltaje máx\./)).toBeTruthy();
  });

  it("guarda la lista de inversores y la potencia objetivo", async () => {
    vi.mocked(equipo.guardarEquipo).mockResolvedValue(CONFIG(2) as never);
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1);
    fireEvent.click(screen.getByText("+ Agregar"));
    llenarInversor(2, "SMA", "Sunny", "100");
    expect((screen.getByLabelText("Ángulo de montaje") as HTMLInputElement).value).toBe("7.5");

    await act(async () => fireEvent.click(screen.getByText("Guardar y calcular")));

    expect(equipo.guardarEquipo).toHaveBeenCalledOnce();
    const [, datos] = vi.mocked(equipo.guardarEquipo).mock.calls[0];
    expect(datos.potencia_objetivo_kwp).toBe(316);
    // El ángulo viene en 7,5° por defecto y se puede cambiar (revisión con Anita)
    expect(datos.angulo_montaje).toBe(7.5);
    expect(datos.inversores.map((i) => [i.marca, i.potencia_kw])).toEqual([
      ["Huawei", 160],
      ["SMA", 100],
    ]);
  });

  it("dice cuál inversor tiene el problema y no guarda", async () => {
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel();
    llenarInversor(1);
    fireEvent.click(screen.getByText("+ Agregar"));
    escribir(camposDe(2)[0], "");
    escribir(camposDe(2)[3], "1100"); // Vmax sin Vmin

    await act(async () => fireEvent.click(screen.getByText("Guardar y calcular")));
    // El error aparece junto al campo del inversor que lo tiene
    expect(within(tarjeta(2)).getByText("Escribe la marca.")).toBeTruthy();
    expect(within(tarjeta(1)).queryByText(/Escribe la marca/)).toBeNull();

    escribir(camposDe(2)[0], "SMA");
    await act(async () => fireEvent.click(screen.getByText("Guardar y calcular")));
    expect(within(tarjeta(2)).getByText("Ingresa los dos voltajes o ninguno.")).toBeTruthy();
    expect(equipo.guardarEquipo).not.toHaveBeenCalled();
  });

  it("elegir del catálogo llena los datos del inversor", async () => {
    paso2();
    await screen.findByText("Panel solar");
    const catalogo = await within(tarjeta(1)).findByDisplayValue("Ingreso manual");
    fireEvent.change(catalogo, { target: { value: "3" } });

    const [marca, modelo, potencia, vmax, vmin, mppts] = camposDe(1) as HTMLInputElement[];
    expect([marca.value, modelo.value, potencia.value, vmax.value, vmin.value, mppts.value]).toEqual([
      "Huawei",
      "SUN2000-150K",
      "150",
      "1100",
      "200",
      "6",
    ]);
  });

  it("los datos del inversor del catálogo no se editan; «Ingreso manual» los deja en blanco para escribirlos", async () => {
    paso2();
    await screen.findByText("Panel solar");
    const catalogo = await within(tarjeta(1)).findByDisplayValue("Ingreso manual");
    fireEvent.change(catalogo, { target: { value: "3" } });
    expect((camposDe(1) as HTMLInputElement[]).every((c) => c.disabled)).toBe(true);

    fireEvent.change(catalogo, { target: { value: "" } });
    const campos = camposDe(1) as HTMLInputElement[];
    expect(campos.every((c) => !c.disabled && c.value === "")).toBe(true);
    expect((catalogo as HTMLSelectElement).value).toBe("");
    // Escribir la marca y el modelo de uno del catálogo no lo vuelve a bloquear
    escribir(campos[0], "Huawei");
    escribir(campos[1], "SUN2000-150K");
    expect((camposDe(1)[2] as HTMLInputElement).disabled).toBe(false);
  });

  it("un error del servidor no se queda pegado al elegir el inversor del catálogo, que bloquea el campo", async () => {
    const respuesta = {
      status: 422,
      statusText: "Unprocessable Entity",
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: { detail: [{ loc: ["body", "inversores", 0, "potencia_kw"], msg: "Fuera de rango.", type: "less_than_equal" }] },
    };
    vi.mocked(equipo.guardarEquipo).mockRejectedValueOnce(new AxiosError("422", "ERR", undefined, undefined, respuesta as never));
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1);
    await act(async () => fireEvent.click(screen.getByText("Guardar y calcular")));
    expect(within(tarjeta(1)).getByText("Fuera de rango.")).toBeTruthy();

    fireEvent.change(within(tarjeta(1)).getByDisplayValue("Ingreso manual"), { target: { value: "3" } });
    expect(within(tarjeta(1)).queryByText("Fuera de rango.")).toBeNull();
    expect((camposDe(1)[2] as HTMLInputElement).disabled).toBe(true);
  });

  it("la relación fuera de 1 a 1,3 se marca en rojo; dentro del rango, no", async () => {
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1, "Huawei", "SUN2000", "300");
    // 316,3 ÷ 300 = 1,05: dentro del rango
    const relacion = () => screen.getByText(/^Relación paneles \/ inversores/);
    expect(relacion().getAttribute("data-fuera-de-rango")).toBeNull();
    // 316,3 ÷ 400 = 0,79: fuera del rango, se puede seguir
    escribir(camposDe(1)[2], "400");
    expect(relacion().getAttribute("data-fuera-de-rango")).toBe("true");
    expect(relacion().className).toContain("text-red-700");
    expect(screen.getByLabelText("Resumen de inversores").textContent).toContain("El inversor cubre la potencia, pero le sobra capacidad.");
  });

  it("la sugerencia sale con el primer inversor que tiene potencia, aunque otro esté en blanco", async () => {
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1);
    fireEvent.click(screen.getByText("+ Agregar"));
    escribir(camposDe(2)[2], "");
    expect(screen.getByLabelText("Resumen de inversores").textContent).toContain("Inversores: 1 × 160 kW = 160 kW");
  });

  it("quitar un inversor con datos pide confirmación en un aviso de la pantalla; el único no se puede quitar", async () => {
    const navegador = vi.spyOn(window, "confirm");
    paso2();
    await screen.findByText("Panel solar");
    expect((screen.getByLabelText("Quitar inversor 1") as HTMLButtonElement).disabled).toBe(true);

    llenarInversor(1);
    fireEvent.click(screen.getByText("+ Agregar"));
    fireEvent.click(screen.getByLabelText("Quitar inversor 2"));
    const dialogo = screen.getByRole("alertdialog", { name: "¿Quitar el Inversor 2?" });
    expect(within(dialogo).getByText("Se borran su marca, modelo y potencia.")).toBeTruthy();
    fireEvent.click(within(dialogo).getByText("Cancelar"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByLabelText("Inversor 2")).toBeTruthy();

    fireEvent.click(screen.getByLabelText("Quitar inversor 2"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Quitar"));
    expect(screen.queryByLabelText("Inversor 2")).toBeNull();
    // Ya no usa la ventana del navegador
    expect(navegador).not.toHaveBeenCalled();
  });

  it("agregar un inversor a una configuración guardada cuenta como cambio sin guardar", async () => {
    vi.mocked(equipo.obtenerEquipo).mockResolvedValue(CONFIG(1) as never);
    paso2();
    await screen.findByText("Panel solar");
    expect(hayCambiosPendientes()).toBe(false);
    fireEvent.click(screen.getByText("+ Agregar"));
    expect(hayCambiosPendientes()).toBe(true);
  });
});

// Paso 3

const bloque = (x: number, a: number, inversor: number, tipo = "A", en_proporcion = true) => ({
  vertices: [[x + 9.112, 0], [x + 9.112, a * 1.134], [x, a * 1.134], [x, 0]],
  paneles_largo: 4,
  paneles_ancho: a,
  paneles: 4 * a,
  proporcion: (a * 1.134) / 9.112,
  en_proporcion,
  tipo,
  inversor,
});

const inversorLayout = (numero: number, bloques: number, paneles: number) => ({
  numero, marca: "Huawei", modelo: "SUN2000", potencia_kw: 160, bloques, paneles, potencia_kwp: paneles * 0.58,
  relacion_dc_ac: (paneles * 0.58) / 160, paneles_por_string_min: null, paneles_por_string_max: null, paneles_por_string: null,
  strings: null, paneles_sin_string: null, strings_por_mppt: null, compatible: null,
  motivo: "Faltan Vmax y Vmin del inversor para calcular los strings.",
});

const LAYOUT = (inversores = 2) => ({
  proyecto_id: 5,
  parametros: { paneles_largo: 4, pasillo_este_oeste_m: 2, pasillo_norte_sur_m: 2, tolerancia_proporcion: 0.2, capacidad_deseada_kwp: null, paneles_ancho_minimo: 1 },
  bloques: [bloque(0, 24, 0), bloque(12, 24, inversores - 1), bloque(24, 10, 0, "B", false)],
  tipos: [
    { tipo: "A", paneles_largo: 4, paneles_ancho: 24, repeticiones: 2, paneles: 192, proporcion: 2.99, en_proporcion: true },
    { tipo: "B", paneles_largo: 4, paneles_ancho: 10, repeticiones: 1, paneles: 40, proporcion: 1.24, en_proporcion: false },
  ],
  total_paneles: 232, potencia_kwp: 134.56, paneles_ancho_ideal: 24, largo_bloque_m: 9.112, ancho_bloque_m: 27.216,
  separacion_este_oeste_m: 2, separacion_norte_sur_m: 2, area_util_m2: 10000, area_ocupada_m2: 600, capacidad: null,
  inversores: inversores === 2 ? [inversorLayout(1, 2, 136), inversorLayout(2, 1, 96)] : [inversorLayout(1, 3, 232)],
  inversores_sugeridos: 1, advertencias: [], angulo_norte: 0, lado_menor_m: 1.134, ediciones_manuales: 0,
  // 134,56 kWp con 2 inversores de 160 kW: relación 0,42, reserva
  analisis_inversores: {
    paneles: 232, potencia_dc_kwp: 134.56, potencia_ac_kw: 320, relacion_dc_ac: 0.42, estado: "reserva",
    relacion_maxima: 1.3, paneles_admitidos: null, sugeridos: 1, cuenta: "", mensajes: [],
  },
  desactualizado: false, created_at: "2026-10-16T10:00:00Z", updated_at: "2026-10-16T10:00:00Z",
});

async function abrirPaso3(inversores = 2, cambios: Record<string, unknown> = {}) {
  vi.mocked(equipo.obtenerEquipo).mockResolvedValue(CONFIG(inversores) as never);
  vi.mocked(layout.obtenerLayout).mockResolvedValue({ ...LAYOUT(inversores), ...cambios } as never);
  paso3();
  await screen.findByText(/× Huawei SUN2000 de 160 kW/);
}

describe("Paso 3: inversores simples (revisión del 2 de diciembre)", () => {
  it("los inversores son solo la lista, sin el resumen ni el detalle eléctrico", async () => {
    await abrirPaso3();
    expect(screen.getByText("2 × Huawei SUN2000 de 160 kW")).toBeTruthy();
    expect(screen.queryByLabelText("Resumen de inversores")).toBeNull();
    expect(screen.queryByText("Ajustar en el Paso 2")).toBeNull();
    for (const texto of ["BLOQUES POR INVERSOR", "Reagrupar", "Configuración eléctrica", "Configuración válida", "Editar bloques", "Editar datos"]) {
      expect(screen.queryByText(texto)).toBeNull();
    }
    expect(screen.queryByText(/Strings|Relación/)).toBeNull();
  });

  it("la planta y los bloques muestran solo lo que se cotiza", async () => {
    vi.mocked(equipo.obtenerEquipo).mockResolvedValue(CONFIG(2) as never);
    vi.mocked(layout.obtenerLayout).mockResolvedValue({
      ...LAYOUT(2),
      advertencias: ["1 bloque(s) no son compactos: HEXtructure recomienda A = 3 × L por resistencia a sismos."],
    } as never);
    paso3();
    await screen.findByText("Bloques");
    // Área útil solo en m², sin hectáreas
    expect(screen.getByText("10.000 m²")).toBeTruthy();
    expect(screen.queryByText(/ha$/)).toBeNull();
    // Área ocupada en m², sin porcentaje ni la fórmula (recorrido del 14 de diciembre)
    expect(screen.getByText("Área ocupada")).toBeTruthy();
    expect(screen.getByText("600 m²")).toBeTruthy();
    expect(screen.queryByText(/%$/)).toBeNull();
    expect(screen.queryByText(/Ocupación/)).toBeNull();
    // La tabla dice los paneles de cada tipo; sin bloque completo, medidas ni separaciones
    expect(screen.getByText("Paneles por bloque")).toBeTruthy();
    expect(screen.getByText("96")).toBeTruthy();
    expect(screen.getByText("40")).toBeTruthy();
    expect(screen.queryByText(/Bloque completo|Medidas del bloque|Las medidas incluyen/)).toBeNull();
    // Si es compacto lo dice la tabla: el aviso guardado de un layout de antes no se repite
    expect(screen.queryByText(/no son compactos/)).toBeNull();
    // El resumen ya no cuenta "advertencias"
    expect(screen.queryByText(/^advertencias?$/)).toBeNull();
  });

  it("si los bloques dejan a un inversor fuera de 1 a 1,3, la tarjeta de inversores lo dice en rojo", async () => {
    const aviso =
      "Los bloques van enteros a cada inversor: el inversor 1 queda en 1,34 y el inversor 2 queda en 0,67 de relación DC/AC (lo normal es de 1 a 1,3).";
    vi.mocked(layout.obtenerLayout).mockResolvedValue({ ...LAYOUT(2), aviso_reparto: aviso } as never);
    paso3();
    expect((await screen.findByText(aviso)).getAttribute("role")).toBe("alert");
  });

  it("con el reparto parejo no aparece el aviso", async () => {
    await abrirPaso3();
    expect(screen.queryByText(/van enteros a cada inversor/)).toBeNull();
  });

  it("el plano pinta cada bloque con el color de su inversor y la leyenda dice cuántos bloques y paneles van a cada uno", async () => {
    await abrirPaso3();
    // El proyecto de prueba no tiene ubicación: abre en el Plano
    const plano = screen.getByRole("img", { name: "Plano del layout solar" }).parentElement?.parentElement as HTMLElement;
    expect(within(plano).getByText("Inversor 1 · 2 bloques · 136 paneles")).toBeTruthy();
    expect(within(plano).getByText("Inversor 2 · 1 bloque · 96 paneles")).toBeTruthy();
    // El segundo bloque va al Inversor 2: color del Inversor 2, como en el Paso 2
    const poligonos = Array.from(plano.querySelectorAll("polygon")).filter((p) => p.querySelector("title"));
    expect(poligonos[1].querySelector("title")?.textContent).toContain("Inversor 2");
    expect(poligonos[1].getAttribute("class")).toContain("emerald");
    expect(poligonos[0].getAttribute("class")).toContain("sky");
    // La letra del tipo va dentro del bloque
    expect(within(plano).getAllByText("A").length).toBeGreaterThan(0);
  });

  it("si se cambian los datos después de generar, avisa que hay que volver a generar", async () => {
    await abrirPaso3();
    expect(screen.queryByText(/vuelve a generar para ver el resultado/)).toBeNull();
    fireEvent.change(screen.getByLabelText("Pasillo entre columnas (m)"), { target: { value: "3" } });
    expect(screen.getByText("Cambiaste los datos: vuelve a generar para ver el resultado.")).toBeTruthy();
  });
});
