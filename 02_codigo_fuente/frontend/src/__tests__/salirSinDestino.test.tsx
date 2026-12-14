/**
 * Corrida 3 de la E2E: el Gerente salía desde una cotización y el Personal
 * de Producción, al entrar después en el mismo navegador, caía en esa
 * cotización y veía "No tienes permisos". Con "Salir" el login ya no
 * recuerda la pantalla; si la sesión se pierde por otra causa, sí.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RutaProtegida } from "@/components/RutaProtegida";
import { AuthProvider } from "@/context/AuthProvider";
import { useAuth } from "@/hooks/useAuth";

vi.mock("@/services/auth", () => ({
  iniciarSesion: vi.fn().mockResolvedValue({
    access_token: "token",
    usuario: { id: 1, nombre: "Gerente", email: "g@ejemplo.com", permisos: ["historial"], debe_cambiar_password: false },
  }),
  obtenerUsuarioActual: vi.fn(),
  cambiarPassword: vi.fn(),
}));

let auth: ReturnType<typeof useAuth>;

function Sonda() {
  auth = useAuth();
  return <Outlet />;
}

function Login() {
  const estado = useLocation().state as { destino?: string } | null;
  return <p>LOGIN {estado?.destino ?? "sin destino"}</p>;
}

async function montarEnCotizacion() {
  const router = createMemoryRouter(
    [
      {
        element: <Sonda />,
        children: [
          { path: "/login", element: <Login /> },
          { element: <RutaProtegida />, children: [{ path: "/cotizaciones/:id", element: <p>COTIZACION</p> }] },
        ],
      },
    ],
    { initialEntries: ["/login"] },
  );
  render(
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>,
  );
  await act(() => auth.iniciarSesion("g@ejemplo.com", "clave"));
  await act(() => router.navigate("/cotizaciones/7"));
  expect(screen.getByText("COTIZACION")).toBeTruthy();
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("Salir", () => {
  it("con el botón, el login no recuerda la cotización", async () => {
    await montarEnCotizacion();
    act(() => auth.cerrarSesion());
    expect(await screen.findByText("LOGIN sin destino")).toBeTruthy();
  });

  it("al volver a entrar, se recuerda otra vez a dónde iba", async () => {
    await montarEnCotizacion();
    act(() => auth.cerrarSesion());
    await screen.findByText("LOGIN sin destino");
    await act(() => auth.iniciarSesion("g@ejemplo.com", "clave"));
    expect(auth.salioConBoton).toBe(false);
  });
});
