/**
 * Corrida 3 de la E2E: el Gerente salía desde una cotización y el Personal
 * de Producción, al entrar después en el mismo navegador, caía en esa
 * cotización y veía "No tienes permisos". Salir pasa por el inicio, que
 * todos pueden ver, y desde ahí al login.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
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

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Salir", () => {
  it("pasa por el inicio antes de cerrar la sesión, para que el login no recuerde la cotización", async () => {
    const router = createMemoryRouter(
      [
        { path: "/login", element: <p>LOGIN</p> },
        {
          element: <AppLayout />,
          children: [
            { path: "/", element: <p>INICIO</p> },
            { path: "/cotizaciones/:id", element: <p>COTIZACION</p> },
          ],
        },
      ],
      { initialEntries: ["/cotizaciones/7"] },
    );
    render(
      <TemaProvider>
        <RouterProvider router={router} />
      </TemaProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Salir" }));
    await waitFor(() => expect(cerrarSesion).toHaveBeenCalledOnce());
    expect(router.state.location.pathname).toBe("/");
  });
});
