import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CotizacionDetallePage } from "@/pages/CotizacionDetallePage";
import { DespachoPage } from "@/pages/DespachoPage";
import { HistorialPage } from "@/pages/HistorialPage";
import { InicioPage } from "@/pages/InicioPage";
import { SeguimientoPage } from "@/pages/SeguimientoPage";
import * as cotizaciones from "@/services/cotizaciones";
import * as proyectos from "@/services/proyectos";
import * as validacion from "@/services/validacion";
import { Permiso, type CotizacionDetalle, type Proyecto, type Validacion } from "@/types/api";

import { PROYECTO, montar } from "./utilidades";

let permisos: string[] = [];
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 1, nombre: "Gerente" },
    tienePermiso: (...pedidos: string[]) => pedidos.some((p) => permisos.includes(p)),
  }),
}));
vi.mock("@/services/planta", () => ({ obtenerPlanta: vi.fn().mockRejectedValue(new Error("sin planta")) }));
vi.mock("@/services/tablero", () => ({ obtenerTablero: vi.fn().mockRejectedValue(new Error("sin tablero")) }));
vi.mock("@/services/proyectos", () => ({ listarProyectos: vi.fn(), eliminarProyecto: vi.fn() }));
vi.mock("@/services/cotizaciones", () => ({
  obtenerCotizacion: vi.fn(),
  cancelarCotizacion: vi.fn(),
  listarCotizaciones: vi.fn(),
}));
vi.mock("@/services/validacion", async (original) => ({
  ...(await original<typeof import("@/services/validacion")>()),
  obtenerValidacion: vi.fn(),
  listarPorDespachar: vi.fn(async () => []),
}));

const CANCELADA_AT = "2026-12-30T15:00:00Z";
const COTIZACION = {
  id: 7,
  numero_proforma: "CT-031-2026",
  estado: "despachada",
  enviada_at: "2026-12-28T10:00:00Z",
  cancelada_at: null,
  cliente_id: 1,
  cliente_nombre: "Cliente Ejemplo",
  cliente_email: null,
  cliente_telefono: null,
  proyecto_id: 12,
  proyecto_nombre: "San Pablo",
  subtotal: "100.00",
  iva_porcentaje: "15.00",
  iva_monto: "15.00",
  total: "115.00",
  plazo_dias: null,
  validez_dias: null,
  garantia_anios: null,
  pagos: [],
  precio_wp: null,
  created_at: "2026-12-28T10:00:00Z",
  updated_at: "2026-12-28T10:00:00Z",
  items: [],
  materiales: [],
} as unknown as CotizacionDetalle;
const VALIDACION = {
  cotizacion_id: 7,
  numero_proforma: "CT-031-2026",
  cliente_nombre: "Cliente Ejemplo",
  proyecto_nombre: "San Pablo",
  estado: "cotizada",
  cancelada_at: CANCELADA_AT,
  created_at: "2026-12-28T10:00:00Z",
  materiales: [],
  despacho: null,
  recepcion: null,
  linea_tiempo: [
    { estado: "cotizada", alcanzado: true, fecha: "2026-12-28T10:00:00Z", responsable: "Gerente" },
    { estado: "despachada", alcanzado: false, fecha: null, responsable: null },
  ],
  destino_sugerido: null,
} as unknown as Validacion;

beforeEach(() => {
  permisos = Object.values(Permiso);
  vi.mocked(cotizaciones.obtenerCotizacion).mockResolvedValue(COTIZACION);
  vi.mocked(cotizaciones.cancelarCotizacion).mockResolvedValue({ ...COTIZACION, cancelada_at: CANCELADA_AT });
  vi.mocked(validacion.obtenerValidacion).mockResolvedValue(VALIDACION);
  vi.mocked(proyectos.listarProyectos).mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const detalle = () => montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);

describe("Cancelar un proyecto con la proforma enviada", () => {
  it("pide confirmar, lo marca Cancelada y quita los envíos", async () => {
    detalle();
    fireEvent.click(await screen.findByText("Cancelar proyecto"));
    const dialogo = screen.getByRole("alertdialog");
    expect(within(dialogo).getByText("¿Cancelar San Pablo?")).toBeTruthy();
    expect(cotizaciones.cancelarCotizacion).not.toHaveBeenCalled();

    await act(async () => fireEvent.click(within(dialogo).getByText("Cancelar proyecto")));
    expect(cotizaciones.cancelarCotizacion).toHaveBeenCalledWith(7);
    expect(await screen.findByText("Cancelada")).toBeTruthy();
    expect(screen.queryByText("Enviar por correo")).toBeNull();
    expect(screen.queryByText("Cancelar proyecto")).toBeNull();
    expect(screen.getByText("Descargar PDF")).toBeTruthy();
  });

  it("Volver cierra sin cancelar", async () => {
    detalle();
    fireEvent.click(await screen.findByText("Cancelar proyecto"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Volver"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(cotizaciones.cancelarCotizacion).not.toHaveBeenCalled();
  });

  it("si falla se ve el error y sigue como estaba", async () => {
    vi.mocked(cotizaciones.cancelarCotizacion).mockRejectedValue(new Error("sin red"));
    detalle();
    fireEvent.click(await screen.findByText("Cancelar proyecto"));
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Cancelar proyecto")));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Cancelar proyecto")).toBeTruthy();
  });

  it("una instalada, o quien solo consulta, no ve el botón", async () => {
    vi.mocked(cotizaciones.obtenerCotizacion).mockResolvedValue({ ...COTIZACION, estado: "instalada" });
    detalle();
    await screen.findByText("Cliente Ejemplo");
    expect(screen.queryByText("Cancelar proyecto")).toBeNull();
    cleanup();

    permisos = [Permiso.HISTORIAL];
    vi.mocked(cotizaciones.obtenerCotizacion).mockResolvedValue(COTIZACION);
    detalle();
    await screen.findByText("Cliente Ejemplo");
    expect(screen.queryByText("Cancelar proyecto")).toBeNull();
  });
});

describe("Una cancelada en las demás pantallas", () => {
  it("el historial la etiqueta y permite filtrarlas", async () => {
    vi.mocked(cotizaciones.listarCotizaciones).mockResolvedValue({
      resultados: [{ ...COTIZACION, cancelada_at: CANCELADA_AT }],
      total: 1,
      pagina: 1,
      por_pagina: 20,
      total_paginas: 1,
    });
    montar(<HistorialPage vista="cotizaciones" />, "/consultas/cotizaciones?estado=cancelada", ["/consultas/cotizaciones"]);
    const fila = (await screen.findByText("Cliente Ejemplo")).closest("tr") as HTMLElement;
    expect(within(fila).getByText("Cancelada")).toBeTruthy();
    expect(vi.mocked(cotizaciones.listarCotizaciones).mock.calls[0][0]).toMatchObject({ estado: "cancelada" });
  });

  it("en el Dashboard el proyecto sale como Cancelado", async () => {
    vi.mocked(proyectos.listarProyectos).mockResolvedValue([
      { ...PROYECTO, estado: "cotizado", cotizacion_id: 7, cancelado: true } as unknown as Proyecto,
    ]);
    montar(<InicioPage />, "/", ["/"]);
    expect(await screen.findByText("Cancelado")).toBeTruthy();
    expect(screen.queryByText("Cotizado")).toBeNull();
  });

  it("no ofrece despacharla", async () => {
    montar(<DespachoPage />, "/validacion/despacho/7", ["/validacion/despacho/:cotizacionId"]);
    expect(await screen.findByText("Esta propuesta está cancelada: el lote no se despacha.")).toBeTruthy();
    expect(screen.queryByText("Ver el reporte de despacho")).toBeNull();
    cleanup();

    montar(<SeguimientoPage />, "/validacion/seguimiento/7", ["/validacion/seguimiento/:cotizacionId"]);
    expect(await screen.findByText(/^Cancelada el/)).toBeTruthy();
    expect(screen.queryByText("Registrar el despacho")).toBeNull();
    expect(screen.queryByText("siguiente")).toBeNull();
  });
});
