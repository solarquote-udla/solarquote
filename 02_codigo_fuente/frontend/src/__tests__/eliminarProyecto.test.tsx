import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CotizacionDetallePage } from "@/pages/CotizacionDetallePage";
import { HistorialPage } from "@/pages/HistorialPage";
import * as cotizaciones from "@/services/cotizaciones";
import * as proyectos from "@/services/proyectos";
import { Permiso, type CotizacionDetalle, type Proyecto } from "@/types/api";

import { PROYECTO, montar } from "./utilidades";

let permisos: string[] = [];
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 1, nombre: "Gerente" },
    tienePermiso: (...pedidos: string[]) => pedidos.some((p) => permisos.includes(p)),
  }),
}));
vi.mock("@/services/planta", () => ({ obtenerPlanta: vi.fn().mockRejectedValue(new Error("sin planta")) }));
vi.mock("@/services/validacion", () => ({ obtenerValidacion: vi.fn().mockRejectedValue(new Error("sin seguimiento")) }));
vi.mock("@/services/proyectos", () => ({ listarProyectos: vi.fn(), eliminarProyecto: vi.fn() }));
vi.mock("@/services/cotizaciones", () => ({ obtenerCotizacion: vi.fn() }));

const COTIZACION = {
  id: 7,
  numero_proforma: "CT-031-2026",
  estado: "cotizada",
  enviada_at: null,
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

beforeEach(() => {
  permisos = [Permiso.GENERAR_LAYOUT, Permiso.CARGAR_BOCETO, Permiso.HISTORIAL];
  vi.mocked(proyectos.listarProyectos).mockResolvedValue([PROYECTO as unknown as Proyecto]);
  vi.mocked(proyectos.eliminarProyecto).mockResolvedValue();
  vi.mocked(cotizaciones.obtenerCotizacion).mockResolvedValue(COTIZACION);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const enCurso = () =>
  montar(<HistorialPage vista="en-curso" />, "/consultas/proyectos", ["/consultas/proyectos"]);
const detalle = () => montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);

async function confirmar() {
  const dialogo = screen.getByRole("alertdialog");
  await act(async () => fireEvent.click(within(dialogo).getByText("Eliminar proyecto")));
}

describe("Eliminar un proyecto en curso", () => {
  it("pide confirmar, lo borra y lo quita de la lista", async () => {
    enCurso();
    fireEvent.click(await screen.findByLabelText("Eliminar el proyecto San Pablo"));
    expect(screen.getByText("¿Eliminar San Pablo?")).toBeTruthy();
    expect(proyectos.eliminarProyecto).not.toHaveBeenCalled();

    await confirmar();
    expect(proyectos.eliminarProyecto).toHaveBeenCalledWith(PROYECTO.id);
    expect(await screen.findByText("Se eliminó el proyecto San Pablo.")).toBeTruthy();
    expect(screen.queryByLabelText("Eliminar el proyecto San Pablo")).toBeNull();
  });

  it("Cancelar no borra nada", async () => {
    enCurso();
    fireEvent.click(await screen.findByLabelText("Eliminar el proyecto San Pablo"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Cancelar"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(proyectos.eliminarProyecto).not.toHaveBeenCalled();
  });

  it("si falla, el proyecto sigue en la lista y se ve el error", async () => {
    vi.mocked(proyectos.eliminarProyecto).mockRejectedValue(new Error("sin red"));
    enCurso();
    fireEvent.click(await screen.findByLabelText("Eliminar el proyecto San Pablo"));
    await confirmar();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByLabelText("Eliminar el proyecto San Pablo")).toBeTruthy();
  });

  it("quien solo consulta no ve el botón", async () => {
    permisos = [Permiso.HISTORIAL];
    enCurso();
    await screen.findByText("San Pablo");
    expect(screen.queryByLabelText("Eliminar el proyecto San Pablo")).toBeNull();
  });
});

describe("Eliminar un proyecto ya cotizado, desde su cotización", () => {
  it("avisa que se borra la proforma y vuelve a Cotizaciones", async () => {
    const { router } = detalle();
    fireEvent.click(await screen.findByText("Eliminar proyecto"));
    expect(screen.getByRole("alertdialog").textContent).toContain("CT-031-2026");
    await confirmar();
    expect(proyectos.eliminarProyecto).toHaveBeenCalledWith(12);
    await waitFor(() => expect(router.state.location.pathname).toBe("/consultas/cotizaciones"));
  });

  it.each([
    ["ya se envió", { enviada_at: "2026-12-29T10:00:00Z" }],
    ["ya se despachó", { estado: "despachada" }],
    ["no tiene proyecto", { proyecto_id: null }],
  ])("no aparece si %s", async (_, cambios) => {
    vi.mocked(cotizaciones.obtenerCotizacion).mockResolvedValue({ ...COTIZACION, ...cambios } as CotizacionDetalle);
    detalle();
    await screen.findByText("Cliente Ejemplo");
    expect(screen.queryByText("Eliminar proyecto")).toBeNull();
  });
});
