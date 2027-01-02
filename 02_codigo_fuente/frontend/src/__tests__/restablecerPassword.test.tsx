/**
 * Contraseña olvidada (RF-11, DS-10): del login al enlace del correo y de
 * vuelta al login con la contraseña nueva.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { AxiosError, type AxiosResponse } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginPage } from "@/pages/LoginPage";
import { OlvidePasswordPage } from "@/pages/OlvidePasswordPage";
import { RestablecerPasswordPage } from "@/pages/RestablecerPasswordPage";
import * as auth from "@/services/auth";

const cerrarSesion = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ autenticado: false, cargando: false, usuario: null, iniciarSesion: vi.fn(), cerrarSesion }),
}));
vi.mock("@/services/auth", () => ({ pedirEnlacePassword: vi.fn(), restablecerPassword: vi.fn() }));

const MENSAJE = "Si ese correo tiene una cuenta, te llegará un enlace.";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function abrir(ruta: string) {
  const router = createMemoryRouter(
    [
      { path: "/login", element: <LoginPage /> },
      { path: "/olvide-password", element: <OlvidePasswordPage /> },
      { path: "/restablecer-password", element: <RestablecerPasswordPage /> },
    ],
    { initialEntries: [ruta] },
  );
  render(<RouterProvider router={router} />);
  return router;
}

function errorDelBackend(status: number, detail: string) {
  return new AxiosError("error", "x", undefined, undefined, { status, data: { detail } } as AxiosResponse);
}

const escribir = (etiqueta: RegExp, valor: string) =>
  fireEvent.change(screen.getByLabelText(etiqueta), { target: { value: valor } });

async function dobleClic(nombre: string) {
  await act(async () => {
    fireEvent.click(screen.getByText(nombre));
    fireEvent.click(screen.getByText(nombre));
  });
}

describe("Pedir el enlace", () => {
  it("lleva el correo escrito en el login, lo pide una sola vez y avisa que revise el correo", async () => {
    vi.mocked(auth.pedirEnlacePassword).mockResolvedValue(MENSAJE);
    abrir("/login");
    escribir(/^correo/i, "ana@ejemplo.com");
    await act(async () => fireEvent.click(screen.getByText("¿Olvidaste tu contraseña?")));

    await dobleClic("Enviar enlace");

    expect(auth.pedirEnlacePassword).toHaveBeenCalledExactlyOnceWith("ana@ejemplo.com");
    expect(screen.getByText("Revisa tu correo")).toBeTruthy();
    expect(screen.getByText(MENSAJE)).toBeTruthy();
  });

  it("si el servidor no puede enviar correos, muestra a quién acudir", async () => {
    vi.mocked(auth.pedirEnlacePassword).mockRejectedValue(errorDelBackend(503, "Pide a otro Gerente General"));
    abrir("/olvide-password");
    escribir(/^correo/i, "ana@ejemplo.com");
    await dobleClic("Enviar enlace");
    expect(screen.getByRole("alert").textContent).toBe("Pide a otro Gerente General");
  });
});

describe("Crear la contraseña nueva", () => {
  it("la guarda con el token del enlace, cierra la sesión y vuelve al login", async () => {
    vi.mocked(auth.restablecerPassword).mockResolvedValue();
    const router = abrir("/restablecer-password#abc.def.ghi");
    escribir(/^nueva contraseña/i, "NuevaClave9");
    escribir(/^repite/i, "NuevaClave9");

    await dobleClic("Guardar contraseña");

    expect(auth.restablecerPassword).toHaveBeenCalledExactlyOnceWith("abc.def.ghi", "NuevaClave9");
    expect(cerrarSesion).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe("/login");
    expect(screen.getByText(/contraseña nueva quedó guardada/)).toBeTruthy();
  });

  it("no envía si no coinciden o no cumplen la política", async () => {
    abrir("/restablecer-password#abc");
    escribir(/^nueva contraseña/i, "NuevaClave9");
    escribir(/^repite/i, "NuevaClave8");
    await dobleClic("Guardar contraseña");
    expect(screen.getByRole("alert").textContent).toBe("Las contraseñas no coinciden");
    escribir(/^nueva contraseña/i, "corta");
    await dobleClic("Guardar contraseña");
    expect(auth.restablecerPassword).not.toHaveBeenCalled();
  });

  it("con un enlace vencido muestra el motivo y deja pedir otro", async () => {
    vi.mocked(auth.restablecerPassword).mockRejectedValue(errorDelBackend(400, "Este enlace ya venció o ya se usó."));
    const router = abrir("/restablecer-password#abc");
    escribir(/^nueva contraseña/i, "NuevaClave9");
    escribir(/^repite/i, "NuevaClave9");
    await dobleClic("Guardar contraseña");
    expect(screen.getByRole("alert").textContent).toContain("ya venció");
    await act(async () => fireEvent.click(screen.getByText("Pedir otro enlace")));
    expect(router.state.location.pathname).toBe("/olvide-password");
  });

  it("sin token avisa que el enlace está incompleto", () => {
    abrir("/restablecer-password");
    expect(screen.getByText("El enlace está incompleto")).toBeTruthy();
    expect(screen.queryByText("Guardar contraseña")).toBeNull();
  });
});
