/**
 * Varios inversores (PR B): Paso 2 con una tarjeta por inversor y la
 * sugerencia con su cuenta; Paso 3 con una tarjeta simple de inversores
 * (revisión del 2 de diciembre: sin reparto por bloque ni strings).
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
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
  it("la relación DC/AC aparece al escribir la potencia objetivo y 'Usar 2 inversores' agrega uno copiando el anterior", async () => {
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1);

    // 316 kWp ÷ 550 Wp = 575 paneles (316,25 kWp) para 160 kW: relación 1,98; se sugieren 2
    // El cálculo técnico a la vista, explicado en palabras sencillas (revisión con Anita del 1 de diciembre)
    const caja = screen.getByLabelText("Relación DC/AC");
    expect(caja.textContent).toContain("Relación DC/AC = 316,3 kWp ÷ 160 kW = 1,98");
    expect(caja.textContent).toContain(
      "Mayor que 1,3: en las horas de más sol los paneles producen más de lo que los inversores pueden convertir, y esa parte se pierde (recorte).",
    );
    expect(caja.textContent).toContain("Inversores sugeridos con el modelo del inversor 1 (160 kW):");
    expect(caja.textContent).toContain("Por potencia, con la relación máxima de 1,3: 316,3 kWp ÷ (160 kW × 1,3) = 1,52");
    expect(caja.textContent).toContain("Se toma el mayor, redondeado hacia arriba: 2.");
    expect(screen.queryByText("Ver cálculo")).toBeNull();
    // El terreno de prueba tiene 1 m² útil: avisa que no caben, con la cuenta
    expect(screen.getByText(/No caben: 575 paneles ocupan 1\.485 m² y el terreno útil tiene 1 m²/)).toBeTruthy();
    fireEvent.click(screen.getByText("Usar 2 inversores"));

    const [marca, modelo, potencia] = camposDe(2);
    expect([(marca as HTMLInputElement).value, (modelo as HTMLInputElement).value, (potencia as HTMLInputElement).value]).toEqual([
      "Huawei",
      "SUN2000",
      "160",
    ]);
    expect(screen.queryByText("Usar 2 inversores")).toBeNull();
    // 316,3 kWp para 320 kW: los inversores sobran un poco
    expect(
      screen.getByText("Menor que 1: los inversores tienen más potencia que los paneles. No se pierde energía y queda margen para agregar paneles."),
    ).toBeTruthy();
    expect(screen.queryByText(/^Sugerencia:/)).toBeNull();
    // Mitad de los paneles para cada uno
    expect(within(tarjeta(1)).getByText("~288 paneles")).toBeTruthy();
  });

  it.each([
    // 575 paneles de 2,58 m² ocupan 1.485 m²
    [2000, null],
    [1700, /Es el espacio si todos los paneles estuvieran juntos, sin pasillos entre bloques/],
  ])("con %d m² útiles, «¿Caben en el terreno?» solo aparece si quedan justos", async (area, texto) => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValueOnce({
      ...TERRENO(rect(100, 100)),
      areas: { area_bruta: area, area_caminos: 0, area_util: area },
    } as never);
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    llenarInversor(1);
    if (texto) expect(screen.getByText(texto)).toBeTruthy();
    else expect(screen.queryByText("¿Caben en el terreno?")).toBeNull();
  });

  it("«¿Caben en el terreno?»: cada cuenta coincide con la calculadora y dice si se redondeó", async () => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValueOnce({
      ...TERRENO(rect(100, 100)),
      areas: { area_bruta: 1700, area_caminos: 0, area_util: 1700 },
    } as never);
    paso2();
    await screen.findByText("Panel solar");
    llenarPanel("316");
    // 316.000 ÷ 550 = 574,55: no se instala medio panel, se redondea hacia arriba
    expect(screen.getByText("575 = 316 kWp × 1.000 ÷ 550 Wp = 574,55, hacia arriba")).toBeTruthy();
    // 575 × 2,278 × 1,134 = 1.485,37 m²
    expect(screen.getByText("1.485,37 m² = 575 × 2,278 m × 1,134 m")).toBeTruthy();
    expect(screen.getByText("87,4 % = 1.485,37 m² ÷ 1.700 m²")).toBeTruthy();
  });

  it("la ocupación se calcula con la superficie que se ve, no con la exacta", async () => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValueOnce({
      ...TERRENO(rect(100, 100)),
      areas: { area_bruta: 9, area_caminos: 0, area_util: 9 },
    } as never);
    paso2();
    await screen.findByText("Panel solar");
    // Como el caso de Esteban: 100 kWp con panel de 700 Wp = 143 paneles
    const textos = screen.getAllByRole("textbox");
    ["100", "A", "B", "700", "2278", "1134", "52", "43"].forEach((v, i) => fireEvent.change(textos[i], { target: { value: v } }));
    // 143 × 2,278 × 1,134 = 369,405 m², que se muestra como 369,41.
    // Con la exacta saldría 4.104,5 %; con la que se ve, 369,41 ÷ 9 × 100 = 4.104,56 → 4.104,6 %
    expect(screen.getByText("369,41 m² = 143 × 2,278 m × 1,134 m")).toBeTruthy();
    expect(screen.getByText("4.104,6 % = 369,41 m² ÷ 9 m²")).toBeTruthy();
  });

  it("una cuenta exacta no dice que se redondeó", async () => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValueOnce({
      ...TERRENO(rect(100, 100)),
      areas: { area_bruta: 1000, area_caminos: 0, area_util: 1000 },
    } as never);
    paso2();
    await screen.findByText("Panel solar");
    // 330 kWp ÷ 550 Wp = 600 exacto
    llenarPanel("330");
    expect(screen.getByText("600 = 330 kWp × 1.000 ÷ 550 Wp")).toBeTruthy();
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

  it("con los datos eléctricos, muestra de dónde salen los paneles por string y las entradas", async () => {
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
        "Cada string lleva de 5 a 21 paneles en serie. Mínimo: 200 V ÷ 43 V = 4,65, hacia arriba. Máximo: 1.100 V ÷ 52 V = 21,15, hacia abajo.",
      ),
    ).toBeTruthy();
    // 316 kWp ÷ 580 Wp = 545 paneles; cada inversor admite 6 × 2 × 21 = 252
    expect(screen.getByLabelText("Relación DC/AC").textContent).toContain(
      "Por entradas: 545 paneles ÷ 252 paneles por inversor (6 MPPT × 2 strings × 21 paneles) = 2,16",
    );
  });

  it("los datos eléctricos dicen para qué sirven", async () => {
    paso2();
    await screen.findByText("Panel solar");
    expect(screen.getByText(/Con los voltajes se calcula cuántos paneles van en serie en cada string/)).toBeTruthy();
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
    const catalogo = await within(tarjeta(1)).findByDisplayValue("Escrito a mano");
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

  it("quitar un inversor con datos pide confirmación; el único no se puede quitar", async () => {
    paso2();
    await screen.findByText("Panel solar");
    expect((screen.getByLabelText("Quitar inversor 1") as HTMLButtonElement).disabled).toBe(true);

    llenarInversor(1);
    fireEvent.click(screen.getByText("+ Agregar"));
    const confirmar = vi.spyOn(window, "confirm").mockReturnValue(false);
    fireEvent.click(screen.getByLabelText("Quitar inversor 2"));
    expect(confirmar).toHaveBeenCalledOnce();
    expect(screen.getByLabelText("Inversor 2")).toBeTruthy();

    confirmar.mockReturnValue(true);
    fireEvent.click(screen.getByLabelText("Quitar inversor 2"));
    expect(screen.queryByLabelText("Inversor 2")).toBeNull();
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

// ─── Paso 3 ─────────────────────────────────────────────────────────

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
  await screen.findByLabelText("Relación DC/AC del layout");
}

describe("Paso 3: inversores simples (revisión del 2 de diciembre)", () => {
  it("agrupa los inversores iguales y muestra la relación DC/AC con los paneles del layout", async () => {
    await abrirPaso3();
    expect(screen.getByText("2 × Huawei SUN2000 de 160 kW")).toBeTruthy();
    const caja = screen.getByLabelText("Relación DC/AC del layout");
    expect(caja.textContent).toContain("Relación DC/AC = 134,6 kWp ÷ 320 kW = 0,42");
    expect(caja.textContent).toContain("Con los 232 paneles que entraron en el layout.");
    expect(caja.textContent).toContain("Menor que 1: los inversores tienen más potencia que los paneles.");
    // Con reserva no hay nada que ajustar
    expect(screen.queryByText("Ajustar en el Paso 2")).toBeNull();
    // Sin el detalle eléctrico ni el reparto por inversor
    for (const texto of ["BLOQUES POR INVERSOR", "Reagrupar", "Configuración eléctrica", "Configuración válida", "Editar bloques"]) {
      expect(screen.queryByText(texto)).toBeNull();
    }
    expect(screen.queryByText(/Strings/)).toBeNull();
  });

  it("si los paneles recortan, sugiere cuántos inversores y enlaza al Paso 2", async () => {
    await abrirPaso3(2, {
      analisis_inversores: {
        paneles: 1000, potencia_dc_kwp: 580, potencia_ac_kw: 320, relacion_dc_ac: 1.81, estado: "recorte",
        relacion_maxima: 1.3, paneles_admitidos: null, sugeridos: 3, cuenta: "", mensajes: [],
      },
    });
    const caja = screen.getByLabelText("Relación DC/AC del layout");
    expect(caja.textContent).toContain("Relación DC/AC = 580 kWp ÷ 320 kW = 1,81");
    expect(caja.textContent).toContain("Mayor que 1,3: en las horas de más sol");
    expect(caja.textContent).toContain("Se sugieren 3 inversores del modelo del inversor 1.");
    expect(screen.getByText("Ajustar en el Paso 2")).toBeTruthy();
  });

  it("la planta y los bloques dicen de dónde salen sus números", async () => {
    const base = LAYOUT();
    await abrirPaso3(2, {
      parametros: { ...base.parametros, separacion_paneles_largo_m: 0.06, separacion_paneles_ancho_m: 0.02 },
    });
    expect(screen.getByText("4 × 24 = 96 paneles")).toBeTruthy();
    // 600 m² de bloques en 10.000 m² útiles
    expect(screen.getByText("6 %")).toBeTruthy();
    expect(screen.getByText("Ocupación = área de los bloques ÷ área útil del terreno.")).toBeTruthy();
    expect(screen.getByText("Las medidas incluyen 6 cm entre filas y 2 cm entre paneles, propios de la estructura.")).toBeTruthy();
    // El resumen ya no cuenta "advertencias"
    expect(screen.queryByText(/^advertencias?$/)).toBeNull();
  });
});
