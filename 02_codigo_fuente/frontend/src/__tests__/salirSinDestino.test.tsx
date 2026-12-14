/**
 * Corrida 3 de la E2E: el Gerente salía desde una cotización y el Personal
 * de Producción, al entrar después en el mismo navegador, caía en esa
 * cotización y veía "No tienes permisos". Salir lleva al login sin destino.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AppLayout } from "@/components/AppLayout";
import { TemaProvider } from "@/context/TemaProvider";

const cerrarSesion = vi.fn();

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { nombre: "Gerente", perfil: { nombre: "Gerente General" } },
    cerrarSesion,
    tienePermiso: () => true,
  }),
}));

function Login() {
  const estado = useLocation().state as { destino?: string } | null;
  return <p>LOGIN {estado?.destino ?? "sin destino"}</p>;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Salir", () => {
  it("cierra la sesión y va al login sin recordar la pantalla", async () => {
    const router = createMemoryRouter(
      [
        { path: "/login", element: <Login /> },
        { element: <AppLayout />, children: [{ path: "/cotizaciones/:id", element: <p>COTIZACION</p> }] },
      ],
      { initialEntries: ["/cotizaciones/7"] },
    );
    render(
      <TemaProvider>
        <RouterProvider router={router} />
      </TemaProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    expect(cerrarSesion).toHaveBeenCalledOnce();
    expect(await screen.findByText("LOGIN sin destino")).toBeTruthy();
    expect(router.state.location.pathname).toBe("/login");
  });
});
