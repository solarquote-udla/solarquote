/**
 * Corrida 4 de la E2E y revisión de Joseph del #163: el login vuelve a la
 * pantalla que se quería abrir, pero si esa pantalla es de otro perfil
 * (una pestaña del Gerente que quedó abierta, el token ya vencido) quien
 * entra va al inicio y no a "No tienes permisos".
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RutaProtegida } from "@/components/RutaProtegida";
import { AuthProvider } from "@/context/AuthProvider";
import { guardarToken } from "@/services/api";
import * as auth from "@/services/auth";
import { Permiso, type UsuarioSesion } from "@/types/api";

vi.mock("@/services/auth", () => ({
  iniciarSesion: vi.fn(),
  obtenerUsuarioActual: vi.fn(),
  cambiarPassword: vi.fn(),
}));

const usuario = (permisos: string[]) =>
  ({ id: 2, nombre: "Usuario", email: "u@ejemplo.com", permisos, debe_cambiar_password: false }) as unknown as UsuarioSesion;

const PRODUCCION = usuario([Permiso.DESPACHO, Permiso.RECEPCION]);
const GERENTE = usuario([Permiso.HISTORIAL, Permiso.DESPACHO, Permiso.RECEPCION]);

async function abrir(ruta: string) {
  const { LoginPage } = await import("@/pages/LoginPage");
  const router = createMemoryRouter(
    [
      { path: "/login", element: <LoginPage /> },
      { path: "/sin-permisos", element: <p>SIN PERMISOS</p> },
      {
        element: <RutaProtegida />,
        children: [{ path: "/", element: <p>INICIO</p> }],
      },
      {
        element: <RutaProtegida permisos={[Permiso.HISTORIAL]} />,
        children: [{ path: "/cotizaciones/:id", element: <p>COTIZACION</p> }],
      },
    ],
    { initialEntries: [ruta] },
  );
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  return router;
}

async function entrarCon(quien: UsuarioSesion) {
  vi.mocked(auth.iniciarSesion).mockResolvedValue({ access_token: "nuevo", usuario: quien } as never);
  fireEvent.change(await screen.findByLabelText(/correo/i), { target: { value: "u@ejemplo.com" } });
  fireEvent.change(screen.getByLabelText(/contraseña/i), { target: { value: "clave1234" } });
  fireEvent.submit(screen.getByRole("button", { name: /iniciar sesión|entrar|ingresar/i }).closest("form")!);
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe("Pestaña del Gerente restaurada con el token vencido", () => {
  it("si entra Producción, va al inicio y no a No tienes permisos", async () => {
    guardarToken("vencido");
    vi.mocked(auth.obtenerUsuarioActual).mockRejectedValue(new Error("401"));
    const router = await abrir("/cotizaciones/7");
    await screen.findByLabelText(/correo/i);

    await entrarCon(PRODUCCION);

    expect(await screen.findByText("INICIO")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/");
    expect(screen.queryByText("SIN PERMISOS")).toBeNull();
  });

  it("si vuelve a entrar el Gerente, regresa a la cotización", async () => {
    guardarToken("vencido");
    vi.mocked(auth.obtenerUsuarioActual).mockRejectedValue(new Error("401"));
    const router = await abrir("/cotizaciones/7");
    await screen.findByLabelText(/correo/i);

    await entrarCon(GERENTE);

    expect(await screen.findByText("COTIZACION")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/cotizaciones/7");
  });
});

describe("Pantalla sin permiso fuera del login", () => {
  it("con la sesión abierta, sigue mostrando No tienes permisos", async () => {
    guardarToken("vigente");
    vi.mocked(auth.obtenerUsuarioActual).mockResolvedValue(PRODUCCION);
    await abrir("/cotizaciones/7");

    expect(await screen.findByText("SIN PERMISOS")).toBeTruthy();
  });
});
