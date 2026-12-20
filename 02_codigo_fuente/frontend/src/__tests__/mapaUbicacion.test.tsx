/**
 * Mapa satelital del Paso 1 con Leaflet real (sin clics: jsdom no calcula
 * posiciones). Se verifica la capa satelital, el norte y el marcador.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MapaUbicacion } from "@/components/MapaUbicacion";

afterEach(cleanup);

describe("MapaUbicacion", () => {
  it("usa la imagen satelital y muestra el norte", () => {
    const { container } = render(<MapaUbicacion valor={null} onCambio={vi.fn()} />);
    expect(screen.getByRole("application", { name: /Mapa satelital/ })).toBeTruthy();
    const tiles = Array.from(container.querySelectorAll("img.leaflet-tile")).map((i) => i.getAttribute("src") ?? "");
    expect(tiles.length).toBeGreaterThan(0);
    // Satélite con los nombres de calles y lugares encima (revisión del 20 de diciembre)
    expect(tiles.some((src) => src.includes("World_Imagery"))).toBe(true);
    expect(tiles.some((src) => src.includes("Reference/World_Transportation"))).toBe(true);
    expect(tiles.some((src) => src.includes("Reference/World_Boundaries_and_Places"))).toBe(true);
    expect(tiles.some((src) => src.includes("World_Street_Map"))).toBe(false);
    expect(screen.getByText("N")).toBeTruthy();
    expect(container.querySelector(".leaflet-control-attribution")?.textContent).toMatch(/Esri/);
  });

  it("se puede pasar a la vista de calles", () => {
    const { container } = render(<MapaUbicacion valor={{ latitud: 0.2288, longitud: -78.2614 }} onCambio={vi.fn()} />);
    const calles = screen.getByLabelText("Calles") as HTMLInputElement;
    fireEvent.click(calles);
    const tiles = Array.from(container.querySelectorAll("img.leaflet-tile")).map((i) => i.getAttribute("src") ?? "");
    expect(tiles.some((src) => src.includes("World_Street_Map"))).toBe(true);
    expect(tiles.some((src) => src.includes("World_Imagery"))).toBe(false);
    // Tampoco con los números de casa: el mapa de calles se pide hasta el zoom 17
    for (let i = 0; i < 6; i++) fireEvent.click(screen.getByTitle("Zoom in"));
    const calleCerca = Array.from(container.querySelectorAll("img.leaflet-tile"))
      .map((i) => i.getAttribute("src") ?? "")
      .filter((src) => src.includes("World_Street_Map"));
    expect(calleCerca.length).toBeGreaterThan(0);
    expect(calleCerca.every((src) => /\/tile\/17\//.test(src))).toBe(true);
  });

  it("más cerca que la imagen disponible, se agranda la última en vez de pedir una que no existe", () => {
    const { container } = render(<MapaUbicacion valor={{ latitud: 0.2288, longitud: -78.2614 }} onCambio={vi.fn()} />);
    const imagenes = () =>
      Array.from(container.querySelectorAll("img.leaflet-tile"))
        .map((i) => i.getAttribute("src") ?? "")
        .filter((src) => src.includes("World_Imagery"));
    // Con el zoom máximo (20), las imágenes que se piden son de zoom 18
    for (let i = 0; i < 6; i++) fireEvent.click(screen.getByTitle("Zoom in"));
    expect(imagenes().length).toBeGreaterThan(0);
    expect(imagenes().every((src) => /\/tile\/18\//.test(src))).toBe(true);
    // Los nombres, hasta el 17: más cerca Esri agrega los números de casa
    const nombres = Array.from(container.querySelectorAll("img.leaflet-tile"))
      .map((i) => i.getAttribute("src") ?? "")
      .filter((src) => src.includes("Reference/"));
    expect(nombres.length).toBeGreaterThan(0);
    expect(nombres.every((src) => /\/tile\/17\//.test(src))).toBe(true);
  });

  it("sin ubicación no hay marcador; con ubicación aparece y se quita", () => {
    const { container, rerender } = render(<MapaUbicacion valor={null} onCambio={vi.fn()} />);
    expect(container.querySelector(".leaflet-marker-icon")).toBeNull();

    rerender(<MapaUbicacion valor={{ latitud: 0.35, longitud: -78.12 }} onCambio={vi.fn()} />);
    expect(container.querySelectorAll(".leaflet-marker-icon")).toHaveLength(1);

    rerender(<MapaUbicacion valor={{ latitud: 0.36, longitud: -78.13 }} onCambio={vi.fn()} />);
    expect(container.querySelectorAll(".leaflet-marker-icon")).toHaveLength(1);

    rerender(<MapaUbicacion valor={null} onCambio={vi.fn()} />);
    expect(container.querySelector(".leaflet-marker-icon")).toBeNull();
  });
});
