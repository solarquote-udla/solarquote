import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CotizacionDetallePage } from "@/pages/CotizacionDetallePage";
import { HistorialPage, RedirigirHistorial } from "@/pages/HistorialPage";
import { haceDiasISO } from "@/utils/fechas";
import * as cotizaciones from "@/services/cotizaciones";
import * as validacion from "@/services/validacion";

import { PROYECTO, montar } from "./utilidades";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 1, nombre: "Gerente" },
    tienePermiso: () => true,
  }),
}));
vi.mock("@/services/planta", () => ({
  obtenerPlanta: vi.fn().mockResolvedValue({
    cotizacion_id: 7,
    proyecto_id: null,
    terreno: null,
    layout: null,
    cambio_despues_de_cotizar: false,
  }),
}));
vi.mock("@/services/proyectos", () => ({
  listarProyectos: vi.fn(async () => [PROYECTO]),
}));
vi.mock("@/services/validacion", () => ({
  obtenerValidacion: vi.fn(async () => ({
    linea_tiempo: [
      { estado: "cotizada", alcanzado: true, fecha: "2026-10-17T10:00:00Z", responsable: "Santiago" },
      { estado: "despachada", alcanzado: true, fecha: "2026-10-20T10:00:00Z", responsable: "Jorge Vela" },
      { estado: "recibida", alcanzado: false, fecha: null, responsable: null },
      { estado: "instalada", alcanzado: false, fecha: null, responsable: null },
    ],
  })),
}));
vi.mock("@/services/cotizaciones", () => ({
  listarCotizaciones: vi.fn(async () => ({
    resultados: [
      {
        id: 1,
        numero_proforma: null,
        estado: "cotizada",
        cliente_nombre: "Constructora Andina",
        proyecto_id: null,
        proyecto_nombre: null,
        total: "436.77",
        created_at: "2026-10-17T10:00:00Z",
      },
    ],
    total: 1,
    pagina: 1,
    por_pagina: 20,
    total_paginas: 1,
  })),
  obtenerCotizacion: vi.fn(async () => ({
    id: 1,
    numero_proforma: "SQ-0001",
    estado: "cotizada",
    cliente_id: null,
    cliente_nombre: "Constructora Andina",
    cliente_email: "contacto@andina.com",
    cliente_telefono: "0999999999",
    proyecto_id: null,
    proyecto_nombre: null,
    subtotal: "379.80",
    iva_porcentaje: "15.00",
    iva_monto: "56.97",
    total: "436.77",
    created_at: "2026-10-17T10:00:00Z",
    updated_at: "2026-10-17T10:00:00Z",
    items: [{ paneles_largo: 4, paneles_ancho: 3, bloques: 1 }],
    materiales: [
      { material_id: 1, codigo: "VAR1650", nombre: "Varilla 1650mm", unidad: "unidad", cantidad: 8, precio_unitario: "7.20" },
    ],
  })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

const cotizacionesPage = (ruta = "/consultas/cotizaciones") =>
  montar(<HistorialPage vista="cotizaciones" />, ruta, ["/consultas/cotizaciones"]);

describe("Consultas (antes Historial, revisión del 16 de diciembre)", () => {
  it("Proyectos en curso muestra los proyectos sin cotizar", async () => {
    montar(<HistorialPage vista="en-curso" />, "/consultas/proyectos", ["/consultas/proyectos"]);

    expect(await screen.findByText("San Pablo")).toBeTruthy();
    expect(screen.queryByText("Constructora Andina")).toBeNull();
    expect(screen.getByRole("heading", { name: "Proyectos en curso" })).toBeTruthy();
  });

  it("Cotizaciones lista las cotizaciones emitidas, sin pestañas", async () => {
    cotizacionesPage();

    expect(await screen.findByText("Constructora Andina")).toBeTruthy();
    expect(screen.getByText("$ 436,77")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Cotizaciones" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "En curso" })).toBeNull();
  });

  it("en el celular las tablas se desplazan a la derecha para llegar a Ver detalle (prueba en el iPhone, 21 de diciembre)", async () => {
    cotizacionesPage();
    await screen.findByText("Constructora Andina");
    const caja = screen.getByTestId("tabla-consultas");
    expect(caja.className).toContain("overflow-x-auto");
    expect(caja.className).not.toContain("overflow-hidden");
    expect(within(caja).getByRole("table").className).toContain("min-w-");
    expect(screen.getByText("Ver detalle").className).toContain("whitespace-nowrap");
    cleanup();

    montar(<HistorialPage vista="en-curso" />, "/consultas/proyectos", ["/consultas/proyectos"]);
    await screen.findByText("San Pablo");
    expect(screen.getByTestId("tabla-consultas").className).toContain("overflow-x-auto");
  });

  it("sin filtros en la URL muestra la última semana, y Ver todas quita la fecha", async () => {
    const { router } = cotizacionesPage();
    await screen.findByText("Constructora Andina");
    const haceUnaSemana = haceDiasISO(7);
    expect(vi.mocked(cotizaciones.listarCotizaciones).mock.calls[0][0]).toMatchObject({ desde: haceUnaSemana, hasta: "" });
    expect(screen.getByText(/Cotizaciones emitidas en la última semana/)).toBeTruthy();
    expect(router.state.location.search).toContain(`desde=${haceUnaSemana}`);

    await act(async () => fireEvent.click(screen.getByText("Ver todas")));
    await waitFor(() => expect(vi.mocked(cotizaciones.listarCotizaciones).mock.calls.at(-1)?.[0]).toMatchObject({ desde: "" }));
    expect(screen.queryByText("Ver todas")).toBeNull();
    // Queda en la URL: al volver o recargar no se impone otra vez la semana
    expect(router.state.location.search).toBe("?todas=1");
  });

  it("con ?todas=1 (al volver o recargar después de Ver todas) no impone la última semana", async () => {
    cotizacionesPage("/consultas/cotizaciones?todas=1");
    await screen.findByText("Constructora Andina");
    expect(vi.mocked(cotizaciones.listarCotizaciones).mock.calls[0][0]).toMatchObject({ desde: "", hasta: "" });
    expect(screen.queryByText("Ver todas")).toBeNull();
  });

  it("Ver detalle vuelve a Cotizaciones con los filtros, no a Proyectos en curso", async () => {
    const { router } = cotizacionesPage("/consultas/cotizaciones?estado=cotizada");
    const fila = (await screen.findByText("Constructora Andina")).closest("tr") as HTMLElement;
    fireEvent.click(within(fila).getByText("Ver detalle"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/cotizaciones/1"));
    expect((router.state.location.state as { volverA: string }).volverA).toBe("/consultas/cotizaciones?estado=cotizada");
  });

  it("con filtros en la URL (al volver del detalle) no impone la última semana", async () => {
    cotizacionesPage("/consultas/cotizaciones?estado=cotizada");
    await screen.findByText("Constructora Andina");
    expect(vi.mocked(cotizaciones.listarCotizaciones).mock.calls[0][0]).toMatchObject({ estado: "cotizada", desde: "" });
  });

  it("buscar por cliente o proforma pasa el texto al servicio y queda en la URL", async () => {
    const { router } = cotizacionesPage();
    await screen.findByText("Constructora Andina");

    fireEvent.change(screen.getByPlaceholderText("Cliente o proforma"), { target: { value: "andina" } });

    await waitFor(() => {
      const llamadas = vi.mocked(cotizaciones.listarCotizaciones).mock.calls;
      expect(llamadas.at(-1)?.[0]).toMatchObject({ buscar: "andina", pagina: 1 });
    });
    // No se pierde al volver del detalle (botón atrás) ni al recargar.
    expect(router.state.location.search).toContain("buscar=andina");
  });

  it("muestra la columna Proforma, con guion si la cotización no tiene número", async () => {
    cotizacionesPage();

    const fila = (await screen.findByText("Constructora Andina")).closest("tr") as HTMLElement;
    const primeraCelda = fila.querySelector("td");
    expect(primeraCelda?.textContent).toBe("—");
  });

  it("cada fila enlaza al detalle de su cotización", async () => {
    cotizacionesPage();

    const fila = (await screen.findByText("Constructora Andina")).closest("tr") as HTMLElement;
    expect(within(fila).getByText("Ver detalle").closest("a")?.getAttribute("href")).toBe("/cotizaciones/1");
  });

  it.each([
    ["/historial", "/consultas/proyectos", ""],
    ["/historial?vista=cotizaciones&estado=cotizada", "/consultas/cotizaciones", "?estado=cotizada"],
  ])("la ruta vieja %s lleva a %s con sus filtros", async (desde, ruta, busqueda) => {
    const router = createMemoryRouter(
      [
        { path: "/historial", element: <RedirigirHistorial /> },
        { path: "/consultas/proyectos", element: <p>PROYECTOS</p> },
        { path: "/consultas/cotizaciones", element: <p>COTIZACIONES</p> },
      ],
      { initialEntries: [desde] },
    );
    render(<RouterProvider router={router} />);
    await waitFor(() => expect(router.state.location.pathname).toBe(ruta));
    expect(router.state.location.search).toBe(busqueda);
  });
});

describe("CotizacionDetallePage", () => {
  it("muestra el cliente, los ítems, los materiales y los totales", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/1", ["/cotizaciones/:cotizacionId"]);

    expect(await screen.findByText("Constructora Andina")).toBeTruthy();
    expect(screen.getByText("Proforma SQ-0001")).toBeTruthy();
    expect(screen.getByText("VAR1650")).toBeTruthy();
    expect(screen.getByText("$ 436,77")).toBeTruthy();
    expect(vi.mocked(cotizaciones.obtenerCotizacion)).toHaveBeenCalledWith(1);
  });

  it("muestra la línea de tiempo de la propuesta, sin el enlace al despacho (RF-16)", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/1", ["/cotizaciones/:cotizacionId"]);

    const linea = await screen.findByRole("list", { name: "Estado de la propuesta" });
    expect(within(linea).getByText("Jorge Vela")).toBeTruthy();
    expect(within(linea).getByText("siguiente")).toBeTruthy();
    // Sin el enlace al despacho y la recepción (revisión del 16 de diciembre)
    expect(screen.queryByText("Ver despacho y recepción")).toBeNull();
    expect(vi.mocked(validacion.obtenerValidacion)).toHaveBeenCalledWith(1);
  });
});
