/**
 * Menú en el celular (RNF-05: despacho y recepción se usan desde el
 * celular). La barra lateral se esconde y se abre con "Menú"; se cierra
 * al elegir una opción, con la X, con Escape o tocando fuera.
 */
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppLayout } from "@/components/AppLayout";
import { TemaProvider } from "@/context/TemaProvider";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 1, nombre: "Jean Paul", perfil: { nombre: "Personal de Producción" } },
    cerrarSesion: vi.fn(),
    tienePermiso: (...permisos: string[]) => permisos.some((p) => ["despacho", "recepcion"].includes(p)),
  }),
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function abrirPantalla() {
  render(
    <MemoryRouter>
      <TemaProvider>
        <AppLayout />
      </TemaProvider>
    </MemoryRouter>,
  );
}

const barra = () => document.getElementById("menu-lateral") as HTMLElement;
const abierta = () => barra().className.includes(" translate-x-0") && !barra().className.includes("-translate-x-full");

describe("Menú en el celular", () => {
  it("arranca escondido y se abre con el botón Menú", () => {
    abrirPantalla();
    const boton = screen.getByRole("button", { name: "Abrir menú" });
    expect(boton.getAttribute("aria-expanded")).toBe("false");
    expect(abierta()).toBe(false);

    fireEvent.click(boton);
    expect(boton.getAttribute("aria-expanded")).toBe("true");
    expect(abierta()).toBe(true);
    // En pantallas medianas la barra se ve siempre, abierta o no
    expect(barra().className).toContain("md:translate-x-0");
  });

  it("cerrado en el celular queda invisible, para que Tab no llegue a sus enlaces", () => {
    abrirPantalla();
    expect(barra().className).toContain("max-md:invisible");

    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    expect(barra().className).not.toContain("invisible");
  });

  it("se cierra al elegir una opción", () => {
    abrirPantalla();
    fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));
    fireEvent.click(within(screen.getByRole("navigation", { name: "Menú principal" })).getByText("Despacho en planta"));
    expect(abierta()).toBe(false);
  });

  it("se cierra con la X, con Escape y tocando fuera", () => {
    abrirPantalla();
    const abrir = () => fireEvent.click(screen.getByRole("button", { name: "Abrir menú" }));

    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cerrar menú" }));
    expect(abierta()).toBe(false);

    abrir();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(abierta()).toBe(false);

    abrir();
    fireEvent.click(document.querySelector('[aria-hidden="true"].fixed') as HTMLElement);
    expect(abierta()).toBe(false);
  });

  it("al abrirlo el foco pasa al primer enlace y lo de atrás queda inerte; al cerrarlo vuelve al botón Menú", () => {
    abrirPantalla();
    const boton = screen.getByRole("button", { name: "Abrir menú" });
    fireEvent.click(boton);
    const menu = screen.getByRole("navigation", { name: "Menú principal" });
    expect(menu.contains(document.activeElement)).toBe(true);
    expect(boton.closest("[inert]")).not.toBeNull();
    // Abierto, la visibilidad no se anima: si se anima, Chrome no deja enfocar el enlace (revisión de Esteban del #221)
    expect(barra().className).not.toContain("visibility");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.activeElement).toBe(boton);
    expect(boton.closest("[inert]")).toBeNull();
  });

  it("el contenido es el ancestro posicionado de lo absoluto, para que la página no se alargue en blanco", () => {
    abrirPantalla();
    expect(document.querySelector("main")?.className).toContain("relative");
  });

  it("sin abrirlo no mueve el foco", () => {
    abrirPantalla();
    expect(document.activeElement).toBe(document.body);
  });

  it("en el celular el usuario y Cambiar contraseña pasan al menú", () => {
    abrirPantalla();
    const enMenu = within(barra());
    expect(enMenu.getByText("Jean Paul")).toBeTruthy();
    expect(enMenu.getByText("Personal de Producción")).toBeTruthy();
    expect(enMenu.getByText("Cambiar contraseña").closest("div")?.className).toContain("md:hidden");
  });
});
