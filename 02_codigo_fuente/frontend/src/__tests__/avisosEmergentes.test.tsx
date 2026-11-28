/**
 * Avisos emergentes en lugar de la franja roja de arriba (revisión del 25
 * de noviembre), y el texto de los bloques no compactos (regla del ancho
 * de HEXtructure: A = 3 × L).
 */
import { useEffect } from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AvisoNoCompacto } from "@/components/AvisoNoCompacto";
import { ContenedorAvisos } from "@/components/ContenedorAvisos";
import { useAvisos, type Avisos } from "@/hooks/useAvisos";
import { TerrenoPage } from "@/pages/TerrenoPage";
import * as proyectos from "@/services/proyectos";
import * as terreno from "@/services/terreno";

import { montar, PROYECTO, rect, TERRENO } from "./utilidades";

vi.mock("@/services/proyectos", () => ({ obtenerProyecto: vi.fn(), crearProyecto: vi.fn(), actualizarProyecto: vi.fn() }));
vi.mock("@/services/terreno", () => ({ obtenerTerreno: vi.fn(), crearTerreno: vi.fn(), actualizarTerreno: vi.fn() }));
vi.mock("@/components/MapaUbicacion", async () => ({ MapaUbicacion: (await import("./mapaFalso")).MapaFalso }));
vi.mock("@/services/geocodificacion", () => ({ buscarDireccion: vi.fn() }));
vi.mock("@/services/clientes", () => ({ listarClientes: vi.fn().mockResolvedValue([]) }));

/** Pantalla mínima que expone sus avisos a la prueba. */
let avisos: Avisos;
function Pantalla() {
  const propios = useAvisos();
  useEffect(() => {
    avisos = propios;
  }, [propios]);
  return null;
}

function montarPantalla() {
  return render(
    <>
      <Pantalla />
      <ContenedorAvisos />
    </>,
  );
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Avisos emergentes", () => {
  it("un error se queda hasta cerrarlo con la ×", () => {
    vi.useFakeTimers();
    montarPantalla();
    act(() => avisos.error("No se pudo guardar el proyecto"));
    const aviso = screen.getByRole("alert");
    expect(within(aviso).getByText("No se pudo completar")).toBeTruthy();
    expect(within(aviso).getByText("No se pudo guardar el proyecto")).toBeTruthy();
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.getByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("lo que salió bien se cierra solo a los 4 segundos", () => {
    vi.useFakeTimers();
    montarPantalla();
    act(() => avisos.exito("Configuración guardada."));
    expect(screen.getByRole("status").textContent).toMatch(/Listo.*Configuración guardada\./);
    act(() => vi.advanceTimersByTime(3_900));
    expect(screen.queryByRole("status")).toBeTruthy();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("cada acción reemplaza el resultado anterior de la pantalla; el aviso ámbar convive", () => {
    montarPantalla();
    act(() => avisos.error("Primero"));
    act(() => avisos.error("Segundo"));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toMatch(/Segundo/);

    act(() => avisos.aviso("Se canceló el procesamiento."));
    act(() => avisos.exito("Guardado"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("status").map((s) => s.dataset.tipo)).toEqual(["aviso", "exito"]);

    act(() => avisos.limpiar());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("con null se quita el error, y al salir de la pantalla se quitan los suyos", () => {
    const { rerender } = montarPantalla();
    act(() => avisos.error("Error"));
    act(() => avisos.error(null));
    expect(screen.queryByRole("alert")).toBeNull();

    act(() => avisos.error("Otro error"));
    rerender(<ContenedorAvisos />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Paso 1: el error al guardar sale emergente", () => {
  beforeEach(() => {
    vi.mocked(proyectos.obtenerProyecto).mockResolvedValue(PROYECTO as never);
    vi.mocked(terreno.obtenerTerreno).mockResolvedValue(TERRENO(rect(100, 60)) as never);
  });

  it("se ve en la esquina, no como franja sobre la pantalla, y al reintentar se quita", async () => {
    vi.mocked(terreno.actualizarTerreno).mockRejectedValueOnce(new Error("caído"));
    montar(<TerrenoPage />, "/generar/5/terreno", ["/generar/:proyectoId/terreno"]);
    await screen.findByText("MEDIDAS DEL TERRENO");
    fireEvent.change(screen.getByLabelText(/^Notas del terreno/), { target: { value: "x" } });

    await act(async () => fireEvent.click(screen.getByText(/Siguiente/)));
    const aviso = screen.getByRole("alert");
    expect(aviso.textContent).toMatch(/No se pudo guardar el proyecto/);
    expect(aviso.className).toMatch(/shadow-lg/);
    expect((aviso.parentElement as HTMLElement).className).toMatch(/fixed/);

    vi.mocked(terreno.actualizarTerreno).mockResolvedValueOnce(TERRENO(rect(100, 60)) as never);
    await act(async () => fireEvent.click(screen.getByText(/Siguiente/)));
    expect(await screen.findByText("PASO 2")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Bloques no compactos", () => {
  it("dice qué es un bloque compacto con las medidas del bloque", () => {
    render(<AvisoNoCompacto tipo="B" repeticiones={2} largo={18} ancho={26} tolerancia={0.2} accion="editarlos" />);
    expect(screen.getByText("Bloques B: no compactos")).toBeTruthy();
    expect(screen.getByText(/^2 bloques de 18 × 26\. Un bloque compacto tiene A = 3 × L: aquí 18 × 54 \(±20 %\)\./)).toBeTruthy();
    expect(screen.getByText(/puedes editarlos o confirmarlos así\.$/)).toBeTruthy();
  });

  it("en singular, un solo bloque", () => {
    render(<AvisoNoCompacto tipo="C" repeticiones={1} largo={10} ancho={12} tolerancia={0.2} accion="editarlo" />);
    expect(screen.getByText("Bloque C: no compacto")).toBeTruthy();
    expect(screen.getByText(/^1 bloque de 10 × 12\..*puedes editarlo o confirmarlo así\.$/)).toBeTruthy();
  });
});
