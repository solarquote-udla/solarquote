/**
 * Paso 1: cada error aparece junto a su campo, en rojo, y no se avanza
 * hasta corregirlo (revisión del 16 de noviembre).
 */
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TerrenoPage } from "@/pages/TerrenoPage";
import * as geocodificacion from "@/services/geocodificacion";
import * as proyectos from "@/services/proyectos";
import * as terreno from "@/services/terreno";

import { montar, PROYECTO, rect, TERRENO } from "./utilidades";

vi.mock("@/services/proyectos", () => ({ obtenerProyecto: vi.fn(), crearProyecto: vi.fn(), actualizarProyecto: vi.fn() }));
vi.mock("@/services/terreno", () => ({ obtenerTerreno: vi.fn(), crearTerreno: vi.fn(), actualizarTerreno: vi.fn() }));
vi.mock("@/components/MapaUbicacion", async () => ({ MapaUbicacion: (await import("./mapaFalso")).MapaFalso }));
vi.mock("@/services/geocodificacion", () => ({ buscarDireccion: vi.fn() }));
vi.mock("@/services/clientes", () => ({
  listarClientes: vi.fn().mockResolvedValue([{ id: 9, nombre: "Cliente", identificacion: "1", activo: true }]),
}));

const campo = (e: RegExp) => screen.getByLabelText(e) as HTMLInputElement;
const escribir = (el: HTMLElement, v: string) => fireEvent.change(el, { target: { value: v } });
const existente = () => montar(<TerrenoPage />, "/generar/5/terreno", ["/generar/:proyectoId/terreno"]);
const nuevo = () => montar(<TerrenoPage />, "/generar", ["/generar"]);
const listo = () => screen.findByText("MEDIDAS DEL TERRENO");
const pestana = (nombre: "Mapa" | "Plano") => fireEvent.click(screen.getByRole("tab", { name: nombre }));
const siguiente = () => act(async () => fireEvent.click(screen.getByText(/Siguiente/)));

/** Mensaje de error asociado al campo, o null si no tiene. */
function errorDe(el: HTMLElement): string | null {
  if (el.getAttribute("aria-invalid") !== "true") return null;
  const id = el.getAttribute("aria-describedby");
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
}

beforeEach(() => {
  vi.mocked(proyectos.obtenerProyecto).mockResolvedValue(PROYECTO as never);
  vi.mocked(terreno.obtenerTerreno).mockResolvedValue(TERRENO(rect(100, 60)) as never);
  vi.mocked(terreno.actualizarTerreno).mockResolvedValue(TERRENO(rect(1, 1)) as never);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Paso 1: errores junto al campo", () => {
  it("proyecto nuevo vacío: marca nombre, cliente, ancho y largo, y no guarda", async () => {
    nuevo();
    await listo();
    await siguiente();

    expect(errorDe(campo(/^Nombre del proyecto/))).toBe("Escribe el nombre del proyecto.");
    expect(campo(/^Cliente/).getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText("Elige el cliente del proyecto.")).toBeTruthy();
    expect(errorDe(campo(/^Ancho \(m\)/))).toBe("Ingresa el ancho o dibuja el contorno.");
    expect(errorDe(campo(/^Largo \(m\)/))).toBe("Ingresa el largo o dibuja el contorno.");
    expect(campo(/^Nombre del proyecto/).className).toMatch(/border-red-500/);
    expect(proyectos.crearProyecto).not.toHaveBeenCalled();
    // Sin mensaje general: cada error está en su campo
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    [/^Ancho \(m\)/, "-5", "Debe ser mayor que cero."],
    [/^Ancho \(m\)/, "0", "Debe ser mayor que cero."],
    [/^Largo \(m\)/, "abc", "Debe ser un número en metros."],
  ])("sin contorno, %s = %j: muestra «%s» y no guarda", async (etiqueta, valor, mensaje) => {
    nuevo();
    await listo();
    escribir(campo(etiqueta), valor);
    await siguiente();

    expect(errorDe(campo(etiqueta))).toBe(mensaje);
    expect(proyectos.crearProyecto).not.toHaveBeenCalled();
  });

  it.each([
    [/^Nombre del proyecto/, "ab", "Debe tener al menos 3 caracteres."],
  ])("%s = %j: muestra «%s» y no guarda", async (etiqueta, valor, mensaje) => {
    existente();
    await listo();
    escribir(campo(etiqueta), valor);
    await siguiente();

    expect(errorDe(campo(etiqueta))).toBe(mensaje);
    expect(terreno.actualizarTerreno).not.toHaveBeenCalled();
    expect(proyectos.actualizarProyecto).not.toHaveBeenCalled();
  });

  it("el error aparece al dejar el campo, no mientras se escribe", async () => {
    nuevo();
    await listo();
    const ancho = campo(/^Ancho \(m\)/);
    escribir(ancho, "-3");
    expect(errorDe(ancho)).toBeNull();
    fireEvent.blur(ancho);
    expect(errorDe(ancho)).toBe("Debe ser mayor que cero.");
    escribir(ancho, "80,5");
    expect(errorDe(ancho)).toBeNull();
  });

  it("al corregir los campos avanza", async () => {
    existente();
    await listo();
    escribir(campo(/^Nombre del proyecto/), "ab");
    await siguiente();
    expect(proyectos.actualizarProyecto).not.toHaveBeenCalled();

    vi.mocked(proyectos.actualizarProyecto).mockResolvedValue(PROYECTO as never);
    escribir(campo(/^Nombre del proyecto/), "Planta norte");
    await siguiente();
    expect(await screen.findByText("PASO 2")).toBeTruthy();
    expect(proyectos.actualizarProyecto).toHaveBeenCalledWith(5, { nombre: "Planta norte" });
  });

  it("los obligatorios llevan el asterisco rojo", async () => {
    nuevo();
    await listo();
    for (const etiqueta of [/^Nombre del proyecto/, /^Cliente/, /^Ancho \(m\)/, /^Largo \(m\)/]) {
      const marca = campo(etiqueta).closest("label")?.querySelector(".text-red-600");
      expect(marca?.textContent?.trim()).toBe("*");
    }
  });
});

describe("Paso 1: ubicación en el mapa", () => {
  it("no hay campos de latitud ni longitud", async () => {
    existente();
    await listo();
    expect(screen.queryByLabelText(/^Latitud/)).toBeNull();
    expect(screen.queryByLabelText(/^Longitud/)).toBeNull();
  });

  it("el punto marcado en el mapa se guarda como latitud y longitud del proyecto", async () => {
    vi.mocked(proyectos.actualizarProyecto).mockResolvedValue(PROYECTO as never);
    existente();
    await listo();
    pestana("Mapa");
    fireEvent.click(screen.getByText("CLIC EN EL MAPA"));
    expect(screen.getByTestId("coordenadas").textContent).toBe("-0,2298, -78,5249");
    await siguiente();
    expect(await screen.findByText("PASO 2")).toBeTruthy();
    expect(proyectos.actualizarProyecto).toHaveBeenCalledWith(5, { latitud: -0.2298, longitud: -78.5249 });
  });

  it("sin ubicación avisa que no se podrá usar el mapa, y ya no hay botón para quitarla", async () => {
    vi.mocked(proyectos.obtenerProyecto).mockResolvedValue({ ...PROYECTO, latitud: null, longitud: null } as never);
    existente();
    await listo();
    expect(screen.getByText(/Sin ubicación, el terreno no se puede ver ni dibujar en el mapa/)).toBeTruthy();
    expect(screen.queryByText("Quitar ubicación")).toBeNull();
  });

  it("un proyecto con solo latitud la conserva y pide marcar el punto", async () => {
    existente();
    await listo();
    expect(screen.getByText(/Tiene latitud 0,1900 pero falta el punto en el mapa/)).toBeTruthy();
  });

  it("un proyecto con terreno abre en el plano; uno nuevo, en el mapa", async () => {
    existente();
    await listo();
    expect(screen.getByRole("tab", { name: "Plano" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.queryByText("CLIC EN EL MAPA")).toBeNull();
    cleanup();

    nuevo();
    await listo();
    expect(screen.getByRole("tab", { name: "Mapa" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("CLIC EN EL MAPA")).toBeTruthy();
  });

  it("cambiar de pestaña no cuenta como cambio sin guardar", async () => {
    existente();
    await listo();
    pestana("Mapa");
    pestana("Plano");
    await siguiente();
    expect(await screen.findByText("PASO 2")).toBeTruthy();
    expect(proyectos.actualizarProyecto).not.toHaveBeenCalled();
  });
});

describe("Paso 1: buscar la dirección", () => {
  const direccion = () => screen.getByLabelText("Dirección o lugar") as HTMLInputElement;

  it("busca, va directo al primer resultado y deja los demás por si no era ese", async () => {
    vi.mocked(geocodificacion.buscarDireccion).mockResolvedValue([
      { nombre: "Fernández Salvador", detalle: "La Concepción, Quito, Pichincha", latitud: -0.1337, longitud: -78.4977 },
      { nombre: "Fernández Salvador", detalle: "Tulcán, Carchi", latitud: 0.81, longitud: -77.71 },
    ]);
    existente();
    await listo();
    escribir(direccion(), "Fernández Salvador, Quito");
    await act(async () => fireEvent.click(screen.getByText("Buscar")));

    expect(geocodificacion.buscarDireccion).toHaveBeenCalledWith("Fernández Salvador, Quito");
    // Directo al primero: punto, mapa y la dirección corta
    expect(screen.getByRole("tab", { name: "Mapa" }).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("marcador").textContent).toBe("-0.1337,-78.4977");
    expect(direccion().value).toBe("Fernández Salvador, La Concepción, Quito, Pichincha");

    // Los otros quedan abajo, con el nombre y el detalle aparte
    expect(screen.getByText("¿No es aquí? Otros lugares con ese nombre:")).toBeTruthy();
    const lista = screen.getByRole("list", { name: "Resultados de la búsqueda" });
    fireEvent.click(within(lista).getByText("Tulcán, Carchi"));
    expect(screen.getByTestId("marcador").textContent).toBe("0.81,-77.71");
    expect(direccion().value).toBe("Fernández Salvador, Tulcán, Carchi");
    expect(screen.queryByRole("list", { name: "Resultados de la búsqueda" })).toBeNull();
  });

  it("con un solo resultado va directo y no muestra lista", async () => {
    vi.mocked(geocodificacion.buscarDireccion).mockResolvedValue([
      { nombre: "Simón Bolívar", detalle: "Otavalo, Imbabura", latitud: 0.2288, longitud: -78.2614 },
    ]);
    existente();
    await listo();
    escribir(direccion(), "Simón Bolívar, Otavalo");
    await act(async () => fireEvent.click(screen.getByText("Buscar")));
    expect(screen.getByTestId("marcador").textContent).toBe("0.2288,-78.2614");
    expect(screen.queryByRole("list", { name: "Resultados de la búsqueda" })).toBeNull();
  });

  it("Enter en el campo también busca", async () => {
    vi.mocked(geocodificacion.buscarDireccion).mockResolvedValue([]);
    existente();
    await listo();
    escribir(direccion(), "Ibarra");
    await act(async () => fireEvent.keyDown(direccion(), { key: "Enter" }));
    expect(geocodificacion.buscarDireccion).toHaveBeenCalledWith("Ibarra");
    expect(screen.getByText(/No se encontró esa dirección/)).toBeTruthy();
  });

  it("con menos de 3 letras no consulta el buscador", async () => {
    existente();
    await listo();
    escribir(direccion(), "Qu");
    await act(async () => fireEvent.click(screen.getByText("Buscar")));
    expect(geocodificacion.buscarDireccion).not.toHaveBeenCalled();
    expect(screen.getByText(/al menos 3 letras/)).toBeTruthy();
  });

  it("si el buscador falla, se puede marcar el punto a mano", async () => {
    vi.mocked(geocodificacion.buscarDireccion).mockRejectedValue(new Error("sin red"));
    existente();
    await listo();
    escribir(direccion(), "Cayambe");
    await act(async () => fireEvent.click(screen.getByText("Buscar")));
    expect(screen.getByText(/Marca el punto directamente en el mapa/)).toBeTruthy();
  });
});

describe("Paso 1: datos del proyecto", () => {
  it("no muestra Proforma ni Fecha: el número y la fecha se asignan al confirmar", async () => {
    existente();
    await listo();
    expect(screen.queryByLabelText(/^Proforma/)).toBeNull();
    // Revisión del 14 de diciembre: la fecha no se podía editar
    expect(screen.queryByLabelText(/^Fecha/)).toBeNull();
    // El crédito de OpenStreetMap va en la esquina del mapa, no debajo del buscador
    expect(screen.queryByText("Direcciones: © OpenStreetMap")).toBeNull();
  });
});
