/**
 * Paso 1 (revisión del 1 de diciembre): el buscador acepta coordenadas
 * pegadas y las coordenadas del contorno se escriben libres.
 */
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TerrenoPage } from "@/pages/TerrenoPage";
import * as geocodificacion from "@/services/geocodificacion";
import * as proyectos from "@/services/proyectos";
import * as terreno from "@/services/terreno";
import { leerCoordenadas } from "@/utils/coordenadas";

import { montar, PROYECTO, rect, TERRENO } from "./utilidades";

vi.mock("@/services/proyectos", () => ({ obtenerProyecto: vi.fn(), crearProyecto: vi.fn(), actualizarProyecto: vi.fn() }));
vi.mock("@/services/terreno", () => ({ obtenerTerreno: vi.fn(), crearTerreno: vi.fn(), actualizarTerreno: vi.fn() }));
vi.mock("@/components/MapaUbicacion", async () => ({ MapaUbicacion: (await import("./mapaFalso")).MapaFalso }));
vi.mock("@/services/geocodificacion", () => ({ buscarDireccion: vi.fn() }));
vi.mock("@/services/clientes", () => ({ listarClientes: vi.fn().mockResolvedValue([]) }));

const existente = () => montar(<TerrenoPage />, "/generar/5/terreno", ["/generar/:proyectoId/terreno"]);
const listo = () => screen.findByText("MEDIDAS DEL TERRENO");

beforeEach(() => {
  vi.mocked(proyectos.obtenerProyecto).mockResolvedValue(PROYECTO as never);
  vi.mocked(terreno.obtenerTerreno).mockResolvedValue(TERRENO(rect(100, 60)) as never);
  vi.mocked(terreno.actualizarTerreno).mockResolvedValue(TERRENO(rect(100, 60)) as never);
  vi.mocked(proyectos.actualizarProyecto).mockResolvedValue(PROYECTO as never);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("leerCoordenadas", () => {
  it.each([
    ["-1.065716, -80.652829", { latitud: -1.065716, longitud: -80.652829 }],
    ["-1.065716 -80.652829", { latitud: -1.065716, longitud: -80.652829 }],
    ["-1,065716; -80,652829", { latitud: -1.065716, longitud: -80.652829 }],
    ["-1,065716 -80,652829", { latitud: -1.065716, longitud: -80.652829 }],
    // Coma sin espacio entre dos números con punto decimal: es separador
    ["-1.065716,-80.652829", { latitud: -1.065716, longitud: -80.652829 }],
    ["-1, -80", { latitud: -1, longitud: -80 }],
    // Como lo muestra Google Maps
    [`1°03'54.9"S 80°39'08.4"W`, { latitud: -1.065250, longitud: -80.652333 }],
    [`0°21'00"N 78°07'30"O`, { latitud: 0.35, longitud: -78.125 }],
  ])("%s", (texto, esperado) => {
    expect(leerCoordenadas(texto)).toEqual(esperado);
  });

  // Revisión de Esteban: un solo número con coma decimal no se parte en dos ("0,19" no es 0 y 19)
  it.each(["Montecristi, Manabí", "Ibarra", "95, -80", "-1.06", "1, 2, 3", "", "0,19", "1,5", "-0,2196", "-78,512", "-1.06,-80"])("%j no son coordenadas", (texto) => {
    expect(leerCoordenadas(texto)).toBeNull();
  });
});

describe("Paso 1: buscador con coordenadas", () => {
  it("coordenadas pegadas ponen el punto exacto sin consultar el buscador de direcciones", async () => {
    existente();
    await listo();
    fireEvent.change(screen.getByLabelText("Dirección o lugar"), { target: { value: "-1.065716, -80.652829" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Buscar" })));

    expect(geocodificacion.buscarDireccion).not.toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: "Mapa" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("marcador").textContent).toBe("-1.065716,-80.652829");
  });

  it("una dirección sigue yendo al buscador", async () => {
    vi.mocked(geocodificacion.buscarDireccion).mockResolvedValue([]);
    existente();
    await listo();
    fireEvent.change(screen.getByLabelText("Dirección o lugar"), { target: { value: "Montecristi, Manabí" } });
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Buscar" })));
    expect(geocodificacion.buscarDireccion).toHaveBeenCalledWith("Montecristi, Manabí");
  });
});

describe("Paso 1: coordenadas del contorno", () => {
  it("sin contorno, Ingresar por coordenadas parte de un cuadrado de 10 m para escribir encima", async () => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValue(null as never);
    existente();
    await listo();
    fireEvent.click(screen.getByText(/Ingresar por coordenadas/));
    expect(screen.getAllByLabelText(/^Vértice \d, [xy]$/).map((i) => (i as HTMLInputElement).value)).toEqual(["0", "0", "10", "0", "10", "10", "0", "10"]);
    expect(screen.getByText(/x hacia el este, y hacia el norte/)).toBeTruthy();
  });

  it("el terreno se guarda con el norte arriba aunque antes tuviera otro", async () => {
    vi.mocked(terreno.obtenerTerreno).mockResolvedValue({ ...TERRENO(rect(100, 60)), orientacion_norte: 90 } as never);
    existente();
    await listo();
    fireEvent.change(screen.getByLabelText(/^Notas del terreno/), { target: { value: "Terreno rectangular" } });
    await act(async () => fireEvent.click(screen.getByText(/Siguiente/)));
    expect(vi.mocked(terreno.actualizarTerreno).mock.calls[0][1].orientacion_norte).toBe(0);
  });

  const abrir = async () => {
    existente();
    await listo();
    fireEvent.click(screen.getByText(/Ingresar por coordenadas/));
  };
  const campo = (n: number, eje: "x" | "y") => screen.getByLabelText(`Vértice ${n}, ${eje}`) as HTMLInputElement;

  it("se puede borrar el valor y escribir otro, y se aplica al salir del campo", async () => {
    await abrir();
    fireEvent.change(campo(2, "y"), { target: { value: "" } });
    expect(campo(2, "y").value).toBe("");
    fireEvent.change(campo(2, "y"), { target: { value: "-26" } });
    fireEvent.blur(campo(2, "y"));
    expect(campo(2, "y").value).toBe("-26");

    await act(async () => fireEvent.click(screen.getByText(/Siguiente/)));
    expect(vi.mocked(terreno.actualizarTerreno).mock.calls[0][1].vertices).toEqual([
      [0, 0],
      [100, -26],
      [100, 60],
      [0, 60],
    ]);
  });

  it("con Enter también se aplica, y acepta coma decimal", async () => {
    await abrir();
    fireEvent.change(campo(4, "x"), { target: { value: "92,5" } });
    fireEvent.keyDown(campo(4, "x"), { key: "Enter" });
    expect(campo(4, "x").value).toBe("92.5");
  });

  it("si no es un número, al salir vuelve al valor anterior sin tocar el terreno", async () => {
    await abrir();
    fireEvent.change(campo(3, "x"), { target: { value: "abc" } });
    expect(campo(3, "x").className).toMatch(/border-red-500/);
    fireEvent.blur(campo(3, "x"));
    expect(campo(3, "x").value).toBe("100");
  });
});
