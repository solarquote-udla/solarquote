import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import App from "@/App";
import { menuVisible } from "@/components/menu";
import { Permiso } from "@/types/api";

afterEach(cleanup);

describe("Aplicación", () => {
  it("arranca con el data router y, sin sesión, lleva al login", async () => {
    window.history.pushState({}, "", "/generar");
    render(<App />);
    expect(await screen.findByText("Iniciar sesión")).toBeTruthy();
    expect(window.location.pathname).toBe("/login");
  });
});

describe("Menú", () => {
  const rutas = (permisos: Permiso[]) =>
    menuVisible((...p) => p.some((x) => permisos.includes(x))).flatMap((g) =>
      g.secciones.flatMap((s) => s.opciones.map((o) => o.ruta)),
    );

  it("Consultas aparece con 'Generar layout' aunque falte 'Historial' (misma regla que la ruta)", () => {
    for (const ruta of ["/consultas/cotizaciones", "/consultas/proyectos"]) {
      expect(rutas([Permiso.GENERAR_LAYOUT])).toContain(ruta);
      expect(rutas([Permiso.HISTORIAL])).toContain(ruta);
      expect(rutas([Permiso.DESPACHO])).not.toContain(ruta);
    }
    // Ya no hay opción Historial en Cálculo (revisión del 16 de diciembre)
    expect(rutas([Permiso.HISTORIAL])).not.toContain("/historial");
  });

  it("Consultas es su propio grupo del menú, entre Cálculo y Operaciones", () => {
    const titulos = menuVisible(() => true).map((g) => g.titulo);
    expect(titulos.indexOf("CONSULTAS")).toBe(titulos.indexOf("CÁLCULO") + 1);
    expect(titulos.indexOf("OPERACIONES")).toBe(titulos.indexOf("CONSULTAS") + 1);
  });

  it("Clientes va en Configuración > Parametrización, no en Operaciones", () => {
    const grupos = menuVisible(() => true);
    const seccion = (titulo: string) =>
      grupos.flatMap((g) => g.secciones.map((s) => ({ grupo: g.titulo, ...s }))).find((s) =>
        s.opciones.some((o) => o.etiqueta === titulo),
      );
    expect(seccion("Clientes")).toMatchObject({ grupo: "CONFIGURACIÓN", titulo: "Parametrización" });
    expect(rutas([Permiso.CLIENTES])).toEqual(["/", "/clientes"]);
  });

  it("Personal de Producción ve solo Dashboard, Despacho y Recepción", () => {
    expect(rutas([Permiso.DESPACHO, Permiso.RECEPCION])).toEqual(["/", "/validacion/despacho", "/validacion/recepcion"]);
  });
});
