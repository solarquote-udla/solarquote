/**
 * Cargar boceto (RF-04) y su confirmación (RF-05).
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MAXIMO_MB } from "@/utils/bocetos";
import { CargarBocetoPage } from "@/pages/CargarBocetoPage";
import { ConfirmacionBocetoPage } from "@/pages/ConfirmacionBocetoPage";
import { HistorialPage } from "@/pages/HistorialPage";
import * as bocetos from "@/services/bocetos";
import * as clientes from "@/services/clientes";
import * as proyectos from "@/services/proyectos";

import { montar, PROYECTO } from "./utilidades";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ usuario: { id: 1, nombre: "Gerente" }, tienePermiso: () => true }),
}));
vi.mock("@/services/proyectos", async () => {
  const { PROYECTO: P } = await import("./utilidades");
  return {
    obtenerProyecto: vi.fn(async () => P),
    crearProyecto: vi.fn(async () => ({ ...P, id: 7, tiene_terreno: false, tiene_equipo: false })),
    listarProyectos: vi.fn(async () => [P]),
  };
});
vi.mock("@/services/clientes", () => ({
  listarClientes: vi.fn(async () => [{ id: 9, nombre: "Cliente", activo: true }]),
  crearCliente: vi.fn(),
}));
vi.mock("@/services/cotizaciones", () => ({ listarCotizaciones: vi.fn() }));
vi.mock("@/services/bocetos", async (original) => ({
  ...(await original<typeof import("@/services/bocetos")>()),
  obtenerBoceto: vi.fn(async () => null),
  cargarBoceto: vi.fn(),
  guardarBloquesBoceto: vi.fn(),
  confirmarYCotizarBoceto: vi.fn(),
  guardarPanelBoceto: vi.fn(),
  obtenerArchivoBoceto: vi.fn(async () => new Blob(["%PDF"])),
}));
vi.mock("@/services/paneles", () => ({
  listarPaneles: vi.fn(async () => [
    { id: 7, marca: "Trina", modelo: "Vertex N", potencia_wp: 720, largo_mm: 2384, ancho_mm: 1303, voc_v: 49, vmp_v: 41, activo: true },
  ]),
}));

const PANEL = { largo_mm: 2278, ancho_mm: 1134, potencia_wp: null, origen: "referencia" as const };

const bloque = (L: number, A: number, B: number, etiqueta: string, en_proporcion: boolean, confianza: number | null = 0.9) => ({
  etiqueta, paneles_largo: L, paneles_ancho: A, repeticiones: B, orientacion: "vertical" as const, confianza,
  paneles: L * A * B, proporcion: (A * 1.134) / (L * 2.278), en_proporcion,
});

const BOCETO = (cambios: Record<string, unknown> = {}) => ({
  proyecto_id: 5, nombre_archivo: "Planta San Pablo.pdf", formato: "pdf" as const, tamano_bytes: 2_400_000, metodo: "ia" as const,
  advertencias: ["Dos bloques del borde sur están tapados por un rótulo."],
  bloques: [bloque(4, 24, 30, "A", true), bloque(4, 10, 2, "B", false, 0.55)],
  total_paneles: 2960, potencia_kwp: null, panel: PANEL, tolerancia_proporcion: 0.2, ediciones_manuales: 0,
  created_at: "2026-10-19T10:00:00Z", updated_at: "2026-10-19T10:00:00Z",
  ...cambios,
});

const errorApi = (status: number, detail: string) =>
  new AxiosError(String(status), "ERR", undefined, undefined, {
    status, data: { detail }, statusText: "", headers: {}, config: { headers: new AxiosHeaders() },
  });

const archivo = (nombre: string, bytes = 100) => new File([new Uint8Array(bytes)], nombre);

function elegirArchivo(f: File) {
  fireEvent.change(screen.getByTestId("archivo-boceto"), { target: { files: [f] } });
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

// Cargar boceto

async function abrirCarga() {
  montar(<CargarBocetoPage />, "/bocetos", ["/bocetos"]);
  await screen.findByText("¿CÓMO SE LEE EL PLANO?");
}

function completarDatos() {
  fireEvent.change(screen.getByPlaceholderText(/San Pablo de Lago/), { target: { value: "San Pablo" } });
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "9" } });
}

const botonProcesar = () => screen.getByText("Procesar boceto") as HTMLButtonElement;

describe("Cargar boceto", () => {
  it("rechaza formatos no admitidos sin llamar al backend", async () => {
    await abrirCarga();
    elegirArchivo(archivo("foto.gif"));
    expect(screen.getByRole("alert").textContent).toContain("Formato no admitido");
    // El número de MB en el mensaje lo hace dinámico el #130 (en revisión);
    // acá solo importa que un archivo más grande que el máximo se rechace.
    elegirArchivo(archivo("grande.pdf", 25 * 1024 * 1024 + 1));
    expect(screen.getByRole("alert").textContent).toContain("supera el máximo");
    completarDatos();
    expect(botonProcesar().disabled).toBe(true);
  });

  it("acepta planos DWG de AutoCAD: se pueden elegir y se leen de la geometría", async () => {
    await abrirCarga();
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(input.accept).toContain(".dwg");
    elegirArchivo(archivo("IMPLANTACION PLANTA.dwg"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/se cuentan los paneles dibujados, sin IA/)).toBeTruthy();
    // Antes de procesarlo no hay vista: se dice por qué y qué se verá después
    expect(screen.getByText(/Los planos de AutoCAD no se pueden mostrar en el navegador/)).toBeTruthy();
  });

  it("muestra la imagen o el PDF elegido antes de procesarlo", async () => {
    // El createObjectURL de Node no acepta el File de jsdom: se reemplaza solo en esta prueba
    const originales = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
    const liberar = vi.fn();
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:vista"), revokeObjectURL: liberar });
    try {
      await abrirCarga();
      elegirArchivo(archivo("foto.jpg"));
      expect((screen.getByAltText("Vista previa del boceto") as HTMLImageElement).src).toBe("blob:vista");
      elegirArchivo(archivo("planta.pdf"));
      expect(screen.getByLabelText("Vista previa del boceto").getAttribute("data")).toBe("blob:vista");
      // Al cambiar de archivo se libera la vista anterior
      expect(liberar).toHaveBeenCalledOnce();
    } finally {
      Object.assign(URL, originales);
    }
  });

  it("explica cómo se lee cada formato: la IA solo con fotos y PDF escaneados", async () => {
    await abrirCarga();
    expect(screen.getByText("Se cuentan los paneles dibujados en el plano. No usa IA.")).toBeTruthy();
    expect(screen.getByText("Si viene de AutoCAD, se leen sus trazos igual que un DXF. Si es escaneado, lo lee la IA.")).toBeTruthy();
    expect(screen.getByText("Lo lee la IA, que estima los bloques.")).toBeTruthy();
    // El máximo sale de TAMANO_MAXIMO_BYTES: sirve con 10 MB y con 25 MB
    expect(screen.getByText(new RegExp(`hasta ${MAXIMO_MB} MB`))).toBeTruthy();
    elegirArchivo(archivo("planta.pdf"));
    expect(screen.getByText(/se leen sus trazos; si es escaneado, con IA/)).toBeTruthy();
    elegirArchivo(archivo("foto.jpg"));
    expect(screen.getByText(/se analiza con IA/)).toBeTruthy();
  });

  it("crea el proyecto, sube el archivo una sola vez y abre la confirmación", async () => {
    vi.mocked(bocetos.cargarBoceto).mockResolvedValue(BOCETO() as never);
    await abrirCarga();
    elegirArchivo(archivo("planta.pdf"));
    expect(botonProcesar().disabled).toBe(true);
    completarDatos();
    expect(botonProcesar().disabled).toBe(false);

    await act(async () => {
      fireEvent.click(botonProcesar());
      fireEvent.click(botonProcesar());
    });

    expect(proyectos.crearProyecto).toHaveBeenCalledOnce();
    expect(proyectos.crearProyecto).toHaveBeenCalledWith(expect.objectContaining({ nombre: "San Pablo", cliente_id: 9 }));
    expect(bocetos.cargarBoceto).toHaveBeenCalledOnce();
    expect(vi.mocked(bocetos.cargarBoceto).mock.calls[0][0]).toBe(7);
    expect(await screen.findByText("CONFIRMACION BOCETO")).toBeTruthy();
  });

  it("si la lectura falla muestra el error y el reintento usa el mismo proyecto", async () => {
    vi.mocked(bocetos.cargarBoceto)
      .mockRejectedValueOnce(errorApi(503, "El análisis con IA no está configurado todavía."))
      .mockResolvedValueOnce(BOCETO() as never);
    await abrirCarga();
    elegirArchivo(archivo("planta.pdf"));
    completarDatos();

    await act(async () => fireEvent.click(botonProcesar()));
    expect(screen.getByRole("alert").textContent).toContain("no está configurado");

    await act(async () => fireEvent.click(botonProcesar()));
    expect(proyectos.crearProyecto).toHaveBeenCalledOnce();
    expect(bocetos.cargarBoceto).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("CONFIRMACION BOCETO")).toBeTruthy();
  });

  it("muestra el avance y se puede cancelar", async () => {
    vi.mocked(bocetos.cargarBoceto).mockImplementation(
      (_id, _archivo, opciones) =>
        new Promise((_ok, falla) => {
          opciones?.onSubido?.();
          opciones?.signal?.addEventListener("abort", () => falla(new Error("cancelado")));
        }),
    );
    await abrirCarga();
    elegirArchivo(archivo("planta.dxf"));
    completarDatos();
    await act(async () => fireEvent.click(botonProcesar()));

    expect(screen.getByText("PROCESANDO BOCETO")).toBeTruthy();
    expect(screen.getByText("Contando los paneles dibujados en el plano de AutoCAD")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByText("Cancelar")));

    expect(screen.getByRole("status").textContent).toContain("Se canceló");
    expect(screen.queryByText("PROCESANDO BOCETO")).toBeNull();
  });

  it("registra el cliente ahí mismo y lo deja elegido (sesión con Santi del 24 de diciembre)", async () => {
    vi.mocked(clientes.listarClientes).mockResolvedValueOnce([]);
    vi.mocked(clientes.crearCliente).mockResolvedValue({
      id: 31, nombre: "Agrícola Imbabura", tipo_identificacion: "cedula", identificacion: "1710034065",
      empresa: null, email: null, telefono: null, direccion: null, activo: true, total_proyectos: 0,
      created_at: "2026-12-25T10:00:00Z", updated_at: "2026-12-25T10:00:00Z",
    } as never);
    await abrirCarga();
    expect(screen.getByText("Todavía no hay clientes: regístralo con «Nuevo cliente».")).toBeTruthy();
    fireEvent.click(screen.getByText("+ Nuevo cliente"));

    const dialogo = screen.getByRole("dialog", { name: "Nuevo cliente" });
    const escribir = (campo: HTMLElement, valor: string) => fireEvent.change(campo, { target: { value: valor } });
    escribir(within(dialogo).getByLabelText(/^Nombre o razón social/), "Agrícola Imbabura");
    escribir(within(dialogo).getByLabelText(/^Tipo de identificación/), "cedula");
    escribir(within(dialogo).getByLabelText(/^Identificación/), "1710034065");
    escribir(within(dialogo).getByLabelText(/^Correo/), "agricola@example.com");
    escribir(within(dialogo).getByLabelText(/^Teléfono/), "0991234567");
    await act(async () => fireEvent.click(within(dialogo).getByText("Registrar cliente")));

    expect(clientes.crearCliente).toHaveBeenCalledOnce();
    expect(screen.queryByRole("dialog")).toBeNull();
    const select = screen.getByRole("combobox") as HTMLSelectElement;
    expect(select.value).toBe("31");
    // Con nombre y archivo ya se puede procesar
    fireEvent.change(screen.getByPlaceholderText(/San Pablo de Lago/), { target: { value: "Planta de prueba" } });
    elegirArchivo(archivo("planta.dxf"));
    expect(botonProcesar().disabled).toBe(false);
  });

  it("en un proyecto existente no ofrece registrar otro cliente", async () => {
    vi.mocked(bocetos.obtenerBoceto).mockResolvedValue(BOCETO() as never);
    montar(<CargarBocetoPage />, "/bocetos/5", ["/bocetos/:proyectoId"]);
    await screen.findByText(/Cargar otro lo reemplaza/);
    expect(screen.queryByText("+ Nuevo cliente")).toBeNull();
  });

  it("en un proyecto existente avisa que reemplaza el boceto anterior", async () => {
    vi.mocked(bocetos.obtenerBoceto).mockResolvedValue(BOCETO() as never);
    montar(<CargarBocetoPage />, "/bocetos/5", ["/bocetos/:proyectoId"]);
    expect(await screen.findByText(/Cargar otro lo reemplaza/)).toBeTruthy();
    expect((screen.getByDisplayValue("Cliente") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});

// Confirmación del boceto

async function abrirConfirmacion(cambios: Record<string, unknown> = {}) {
  vi.mocked(bocetos.obtenerBoceto).mockResolvedValue(BOCETO(cambios) as never);
  montar(<ConfirmacionBocetoPage />, "/bocetos/5/confirmacion", ["/bocetos/:proyectoId/confirmacion"]);
  await screen.findByText("DETALLE DE BLOQUES");
}

const botonConfirmar = () => screen.getByText("Confirmar y generar cotización") as HTMLButtonElement;
const campo = (nombre: string) => screen.getByLabelText(nombre) as HTMLInputElement;

describe("Confirmación del boceto", () => {
  it("muestra los tipos detectados, la confianza y los avisos de la lectura", async () => {
    await abrirConfirmacion();
    expect(campo("A del tipo A").value).toBe("24");
    expect(campo("B del tipo A").value).toBe("30");
    expect(screen.getByText("Confianza de la IA: 55 %")).toBeTruthy();
    expect(screen.getByText("2.960")).toBeTruthy();
    expect(screen.getByText(/tapados por un rótulo/)).toBeTruthy();
    // 4 × 24 no es compacto (A = 3 × L = 12); 4 × 10 sí, dentro del 20 %
    const tabla = within(screen.getByRole("table"));
    expect(tabla.getAllByText("No compacto")).toHaveLength(1);
    expect(tabla.getAllByText("Compacto")).toHaveLength(1);
  });

  it("el resumen cuenta los bloques compactos y los no compactos, y explica el kWp vacío", async () => {
    await abrirConfirmacion();
    // Tipo A: 30 bloques no compactos; tipo B: 2 compactos
    expect(screen.getByText("bloques compactos").previousElementSibling?.textContent).toBe("2");
    expect(screen.getByText("bloques no compactos").previousElementSibling?.textContent).toBe("30");
    expect(screen.getByText(/32 bloques en total/)).toBeTruthy();
    expect(screen.getByText("Sin kWp: el plano dice cuántos paneles hay, pero no su potencia. Elige el panel para calcularla.")).toBeTruthy();
  });

  it("avisa cuántos bloques escalonados se cotizan como una sola estructura (24 de diciembre)", async () => {
    await abrirConfirmacion({ bloques_escalonados: 3 });
    expect(screen.getByText("3 bloques escalonados se cotizan como una sola estructura, por línea de soporte.")).toBeTruthy();
    cleanup();
    await abrirConfirmacion();
    expect(screen.queryByText(/escalonado/)).toBeNull();
  });

  it("cada tipo del esquema dice su tamaño, cuántos hay y si es compacto, no solo con el color", async () => {
    await abrirConfirmacion();
    const tipoA = screen.getByRole("img", { name: "Tipo A: 4 × 24" }).closest("figure") as HTMLElement;
    expect(tipoA.textContent).toBe("Tipo AL 4 × A 24 · 30 bloquesNo compacto");
    // Sin el párrafo de ayuda debajo (pedido de Joseph del 29 de diciembre): cada tipo ya dice si es compacto
    expect(screen.queryByText(/Cada tipo de bloque dibujado/)).toBeNull();
  });

  it("elegir el panel del boceto da los kWp, sin pasar por el Paso 2", async () => {
    const PANEL_TRINA = { largo_mm: 2384, ancho_mm: 1303, potencia_wp: 720, panel_id: 7, origen: "boceto" as const };
    vi.mocked(bocetos.guardarPanelBoceto).mockResolvedValue(BOCETO({ panel: PANEL_TRINA }) as never);
    await abrirConfirmacion();
    // Sin panel, los kWp no se pueden calcular
    expect(screen.getByText("kWp").previousElementSibling?.textContent).toBe("–");
    const selector = (await screen.findByLabelText("Panel")) as HTMLSelectElement;
    expect(selector.value).toBe("");
    expect(within(selector).getByText("Elige el panel")).toBeTruthy();
    await act(async () => fireEvent.change(selector, { target: { value: "7" } }));
    expect(bocetos.guardarPanelBoceto).toHaveBeenCalledWith(5, 7);
    // 2.960 paneles × 720 Wp = 2.131,2 kWp
    expect(screen.getByText("kWp").previousElementSibling?.textContent).toBe("2.131,2");
    expect(screen.getByText(/kWp = 2\.960 paneles × 720 Wp ÷ 1\.000\./)).toBeTruthy();
    expect(screen.queryByText(/Sin kWp/)).toBeNull();
    expect((screen.getByLabelText("Panel") as HTMLSelectElement).value).toBe("7");
  });

  it("un boceto ya cotizado sin panel dice por qué no hay kWp y no ofrece elegirlo", async () => {
    vi.mocked(proyectos.obtenerProyecto).mockResolvedValueOnce({ ...PROYECTO, cotizacion_id: 12, numero_proforma: "CT-012-2026" } as never);
    await abrirConfirmacion();
    expect(screen.getByText("Sin kWp: este boceto se cotizó sin panel.")).toBeTruthy();
    expect(screen.queryByLabelText("Panel")).toBeNull();
  });

  it("dice con qué se leyó el boceto: IA, DXF o geometría del PDF", async () => {
    await abrirConfirmacion();
    expect(screen.getByText(/leído con IA/)).toBeTruthy();
    cleanup();
    await abrirConfirmacion({ metodo: "pdf" });
    expect(screen.getByText(/leído de los trazos del PDF, sin IA/)).toBeTruthy();
    cleanup();
    await abrirConfirmacion({ metodo: "dxf", formato: "dxf" });
    expect(screen.getByText(/leído del plano de AutoCAD, sin IA/)).toBeTruthy();
    // Sin vista previa del DXF: lo dice, y ya no ofrece descargar el mismo archivo que se subió
    expect(screen.getByText("El navegador no puede mostrar planos de AutoCAD. Abajo están los tipos de bloque que se encontraron en el plano.")).toBeTruthy();
    expect(screen.queryByText("Descargar original")).toBeNull();
  });

  it("de un plano de AutoCAD dibuja los bloques que se encontraron, con su tipo y si son compactos", async () => {
    const dibujo = [
      { tipo: "A", paneles_largo: 4, paneles_ancho: 24, vertices: [[0, 0], [9.2, 0], [9.2, 27.7], [0, 27.7]] },
      { tipo: "B", paneles_largo: 4, paneles_ancho: 12, vertices: [[15, 0], [24.2, 0], [24.2, 13.9], [15, 13.9]] },
    ];
    await abrirConfirmacion({ metodo: "dxf", formato: "dxf", dibujo });
    const plano = screen.getByRole("img", { name: "Bloques encontrados en el plano: 2" });
    const bloques = Array.from(plano.querySelectorAll("g"));
    expect(bloques.map((g) => g.getAttribute("data-tipo"))).toEqual(["A", "B"]);
    // 4 × 24 no es compacto (ámbar); 4 × 12 sí (verde), y el texto lo dice además del color
    expect(bloques[0].querySelector("polygon")?.getAttribute("class")).toContain("fill-amber-100");
    expect(bloques[1].querySelector("polygon")?.getAttribute("class")).toContain("fill-green-100");
    expect(bloques[0].querySelector("title")?.textContent).toBe("Tipo A: L 4 × A 24 · no compacto");
    expect(within(plano).getByText("B")).toBeTruthy();
    // La Y del plano va hacia arriba: el bloque B (más bajo) queda pegado al borde de abajo del dibujo
    expect(bloques[1].querySelector("polygon")?.getAttribute("points")).toBe("15,27.7 24.2,27.7 24.2,13.8 15,13.8");
    expect(screen.queryByText(/El navegador no puede mostrar planos de AutoCAD/)).toBeNull();
  });

  it("valida las correcciones en vivo y exige guardarlas antes de confirmar", async () => {
    vi.mocked(bocetos.guardarBloquesBoceto).mockResolvedValue(
      BOCETO({ bloques: [bloque(4, 24, 30, "A", true), bloque(4, 12, 2, "B", true, null)], ediciones_manuales: 1 }) as never,
    );
    await abrirConfirmacion();

    fireEvent.change(campo("L del tipo B"), { target: { value: "3" } });
    expect(screen.getByText(/L debe ser par/)).toBeTruthy();
    expect(botonConfirmar().disabled).toBe(true);

    fireEvent.change(campo("L del tipo B"), { target: { value: "4" } });
    fireEvent.change(campo("A del tipo B"), { target: { value: "12" } });
    expect(within(screen.getByRole("table")).getAllByText("Compacto")).toHaveLength(1); // 4 × 12 es el bloque compacto
    expect(screen.getByText("Guarda los cambios antes de confirmar.")).toBeTruthy();

    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(bocetos.guardarBloquesBoceto).toHaveBeenCalledWith(5, [
      { etiqueta: "A", paneles_largo: 4, paneles_ancho: 24, repeticiones: 30, orientacion: "vertical" },
      { etiqueta: "B", paneles_largo: 4, paneles_ancho: 12, repeticiones: 2, orientacion: "vertical" },
    ]);
    // El tipo A (4 × 24) sigue sin ser compacto: se acepta y ya se puede confirmar
    fireEvent.click(screen.getByLabelText(/Acepto bajo mi responsabilidad/));
    expect(botonConfirmar().disabled).toBe(false);
  });

  it("la orientación ya no se elige a mano: se guarda la que se leyó del plano", async () => {
    vi.mocked(bocetos.guardarBloquesBoceto).mockResolvedValue(BOCETO() as never);
    await abrirConfirmacion();
    expect(screen.queryByLabelText("Orientación del tipo B")).toBeNull();
    expect(screen.queryByText("Filas horizontales")).toBeNull();
    fireEvent.change(campo("A del tipo B"), { target: { value: "12" } });
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(vi.mocked(bocetos.guardarBloquesBoceto).mock.calls[0][1][1]).toMatchObject({ orientacion: "vertical" });
  });

  it("el esquema dibuja cada tipo como en el plano", async () => {
    await abrirConfirmacion();
    const tipoA = screen.getByRole("img", { name: "Tipo A: 4 × 24" });
    // Filas verticales: A (27,2 m) hacia abajo y L (9,1 m) hacia el costado
    expect(Number(tipoA.getAttribute("height"))).toBeGreaterThan(Number(tipoA.getAttribute("width")));
  });

  it("con bloques fuera de proporción exige aceptarlos y confirma una sola vez", async () => {
    vi.mocked(bocetos.confirmarYCotizarBoceto).mockResolvedValue({ id: 42, numero_proforma: "CT-001-2026", total: "10.00" });
    await abrirConfirmacion();
    expect(botonConfirmar().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Acepto bajo mi responsabilidad los 30 bloques/));

    await act(async () => {
      fireEvent.click(botonConfirmar());
      fireEvent.click(botonConfirmar());
    });
    expect(bocetos.confirmarYCotizarBoceto).toHaveBeenCalledOnce();
    expect(bocetos.confirmarYCotizarBoceto).toHaveBeenCalledWith(5, { acepta_fuera_de_proporcion: true });
    expect(await screen.findByText("DETALLE COTIZACION")).toBeTruthy();
  });

  it("agregar y quitar tipos", async () => {
    await abrirConfirmacion();
    fireEvent.click(screen.getByText("+ Agregar tipo"));
    expect(screen.getAllByRole("row")).toHaveLength(4);
    // El tipo nuevo, sin nombre, toma la primera letra libre
    expect(campo("A del tipo C").value).toBe("24");
    fireEvent.click(screen.getByLabelText("Quitar el tipo C"));
    fireEvent.click(screen.getByLabelText("Quitar el tipo A"));
    fireEvent.click(screen.getByLabelText("Quitar el tipo B"));
    expect(screen.getByText("Agrega al menos un tipo de bloque.")).toBeTruthy();
  });

  it("un proyecto cotizado queda de solo lectura y enlaza a su cotización", async () => {
    vi.mocked(proyectos.obtenerProyecto).mockResolvedValueOnce({
      ...PROYECTO, estado: "cotizado", cotizacion_id: 42, numero_proforma: "CT-001-2026",
    } as never);
    await abrirConfirmacion();
    expect(screen.queryByText("Confirmar y generar cotización")).toBeNull();
    expect(screen.queryByText("Guardar cambios")).toBeNull();
    expect(campo("A del tipo A").disabled).toBe(true);
    fireEvent.click(screen.getByText("Ver cotización"));
    expect(await screen.findByText("DETALLE COTIZACION")).toBeTruthy();
  });

  it("sin boceto ofrece cargarlo", async () => {
    vi.mocked(bocetos.obtenerBoceto).mockResolvedValue(null);
    montar(<ConfirmacionBocetoPage />, "/bocetos/5/confirmacion", ["/bocetos/:proyectoId/confirmacion"]);
    fireEvent.click(await screen.findByText("Cargar boceto"));
    expect(await screen.findByText("CARGAR BOCETO")).toBeTruthy();
  });

  it("muestra el error del backend al confirmar", async () => {
    vi.mocked(bocetos.confirmarYCotizarBoceto).mockRejectedValue(errorApi(422, "Falta el precio vigente de VAR1650."));
    await abrirConfirmacion({ bloques: [bloque(4, 12, 30, "A", true)] });
    await act(async () => fireEvent.click(botonConfirmar()));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("VAR1650"));
  });
});

describe("Consultas: proyectos en curso", () => {
  it("un proyecto con boceto se retoma en su confirmación", async () => {
    vi.mocked(proyectos.listarProyectos).mockResolvedValue([{ ...PROYECTO, tiene_boceto: true }] as never);
    montar(<HistorialPage vista="en-curso" />, "/consultas/proyectos", ["/consultas/proyectos"]);
    fireEvent.click(await screen.findByText("Abrir confirmación del boceto"));
    expect(await screen.findByText("CONFIRMACION BOCETO")).toBeTruthy();
  });
});
