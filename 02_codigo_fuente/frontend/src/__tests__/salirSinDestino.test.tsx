/**
 * Corrida 3 de la E2E: el Gerente salía desde una cotización y el Personal
 * de Producción, al entrar después en el mismo navegador, caía en esa
 * cotización y veía "No tienes permisos". Con "Salir" el login ya no
 * recuerda la pantalla; si la sesión se pierde por otra causa, sí.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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

function Sonda() {
  const { iniciarSesion, cerrarSesion, salioConBoton } = useAuth();
  return (
    <>
      <button type="button" onClick={() => void iniciarSesion("g@ejemplo.com", "clave")}>
        entrar
      </button>
      <button type="button" onClick={cerrarSesion}>
        salir
      </button>
      <p>salió con el botón: {String(salioConBoton)}</p>
      <Outlet />
    </>
  );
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
  fireEvent.click(screen.getByRole("button", { name: "entrar" }));
  await screen.findByText("salió con el botón: false");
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
    fireEvent.click(screen.getByRole("button", { name: "salir" }));
    expect(await screen.findByText("LOGIN sin destino")).toBeTruthy();
  });

  it("al volver a entrar, se recuerda otra vez a dónde iba", async () => {
    await montarEnCotizacion();
    fireEvent.click(screen.getByRole("button", { name: "salir" }));
    await screen.findByText("salió con el botón: true");
    fireEvent.click(screen.getByRole("button", { name: "entrar" }));
    expect(await screen.findByText("salió con el botón: false")).toBeTruthy();
  });
});
