/**
 * Indicadores del Dashboard (RF-13): visibilidad por permiso, los
 * cuatro indicadores con datos, el selector de periodo, y que los
 * gráficos sean accesibles (figura con aria-label y lista de valores).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DistribucionEstados } from "@/components/graficos/DistribucionEstados";
import { GraficoBarras } from "@/components/graficos/GraficoBarras";
import { TableroIndicadores } from "@/components/TableroIndicadores";
import * as tableroServicio from "@/services/tablero";
import type { Tablero } from "@/types/api";
import { hoyISO, primerDiaHaceMeses } from "@/utils/fechas";

let permisos: string[] = ["historial"];

// Los accesos directos usan <Link>: hace falta un router alrededor.
function renderTablero() {
  return render(
    <MemoryRouter>
      <TableroIndicadores />
    </MemoryRouter>,
  );
}

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 1, nombre: "Gerente" },
    tienePermiso: (...pedidos: string[]) => pedidos.some((p) => permisos.includes(p)),
  }),
}));

const TABLERO_CON_DATOS: Tablero = {
  resumen: { total_cotizaciones: 3, monto_total: "300.00", paneles_cotizados: 48, potencia_total_kwp: "14.40", bocetos_procesados: 2, lotes_despachados: 1, lotes_recibidos: 0 },
  cotizaciones_por_periodo: [
    { periodo: "2026-09", cantidad: 1, total: "100.00" },
    { periodo: "2026-10", cantidad: 2, total: "200.00" },
  ],
  cotizaciones_por_estado: [
    { estado: "cotizada", cantidad: 2 },
    { estado: "despachada", cantidad: 0 },
    { estado: "recibida", cantidad: 0 },
    { estado: "instalada", cantidad: 0 },
  ],
  clientes_frecuentes: [{ cliente_nombre: "Constructora Andina", cantidad: 2 }],
  materiales_mas_consumidos: [],
};

const TABLERO_VACIO: Tablero = {
  resumen: { total_cotizaciones: 0, monto_total: "0", paneles_cotizados: 0, potencia_total_kwp: "0", bocetos_procesados: 0, lotes_despachados: 0, lotes_recibidos: 0 },
  cotizaciones_por_periodo: [
    { periodo: "2026-09", cantidad: 0, total: "0" },
    { periodo: "2026-10", cantidad: 0, total: "0" },
  ],
  cotizaciones_por_estado: [
    { estado: "cotizada", cantidad: 0 },
    { estado: "despachada", cantidad: 0 },
    { estado: "recibida", cantidad: 0 },
    { estado: "instalada", cantidad: 0 },
  ],
  clientes_frecuentes: [],
  materiales_mas_consumidos: [],
};

vi.mock("@/services/tablero", () => ({
  obtenerTablero: vi.fn(async () => TABLERO_CON_DATOS),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  permisos = ["historial"];
});

describe("TableroIndicadores", () => {
  it("no se muestra sin permiso de historial ni de generar layout", () => {
    permisos = ["clientes"];
    renderTablero();

    expect(screen.queryByText("Indicadores")).toBeNull();
    expect(tableroServicio.obtenerTablero).not.toHaveBeenCalled();
  });

  it("muestra los cuatro indicadores, las tarjetas numéricas y un aviso donde no hay datos", async () => {
    renderTablero();

    expect(await screen.findByText("Indicadores")).toBeTruthy();
    expect(screen.getByText("Cotizaciones por periodo")).toBeTruthy();
    expect(screen.getByText("Distribución por estado")).toBeTruthy();
    expect(screen.getByText("Clientes más frecuentes")).toBeTruthy();
    expect(screen.getByText("Materiales de mayor consumo")).toBeTruthy();
    // Tarjetas del resumen (RF-13): cotizaciones, monto, paneles, potencia y tiempo ahorrado.
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.getByText("$ 300,00")).toBeTruthy();
    expect(screen.getByText("48")).toBeTruthy();
    expect(screen.getByText("14,4 kWp")).toBeTruthy();
    expect(screen.getByText("Bocetos procesados").parentElement?.textContent).toBe("Bocetos procesados2");
    // 3 cotizaciones × 35 min (45 manual − 10 con el sistema, acordado con Joseph) = 105 min.
    expect(screen.getByText("1 h 45 min")).toBeTruthy();
    // materiales_mas_consumidos vino vacío del servicio simulado.
    expect(screen.getByText("Sin datos para este rango.")).toBeTruthy();
  });

  it("sin cotizaciones en el rango, un solo aviso reemplaza los gráficos de periodo y estado", async () => {
    vi.mocked(tableroServicio.obtenerTablero).mockResolvedValueOnce(TABLERO_VACIO);
    renderTablero();

    await screen.findByText("Indicadores");

    expect(screen.getByText("No hay cotizaciones registradas en este rango")).toBeTruthy();
    expect(screen.queryByText("Cotizaciones por periodo")).toBeNull();
    expect(screen.queryByText("Distribución por estado")).toBeNull();
    // Clientes y materiales siguen mostrando su propio aviso, sin cambios.
    expect(screen.getByText("Clientes más frecuentes")).toBeTruthy();
  });

  it("cambiar el periodo vuelve a pedir el tablero", async () => {
    renderTablero();
    await screen.findByText("Indicadores");

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "3 meses" })));

    await waitFor(() => {
      const llamadas = vi.mocked(tableroServicio.obtenerTablero).mock.calls;
      expect(llamadas.length).toBeGreaterThan(1);
      // Revisión propia: cubre primerDiaHaceMeses/hoyISO, no solo que se haya
      // vuelto a llamar: una regresión ahí (p. ej. usar UTC) no rompería nada más.
      const ultima = llamadas.at(-1)?.[0];
      expect(ultima?.desde).toBe(primerDiaHaceMeses(3));
      expect(ultima?.hasta).toBe(hoyISO());
    });
  });
});

describe("GraficoBarras", () => {
  it("es una figura con aria-label y una lista de valores para el lector de pantalla", () => {
    const { container } = render(
      <GraficoBarras
        descripcion="Gráfico de prueba"
        datos={[
          { etiqueta: "A", valor: 1 },
          { etiqueta: "B", valor: 2 },
        ]}
      />,
    );

    const figura = screen.getByRole("figure", { name: "Gráfico de prueba" });
    const valores = within(figura)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(valores).toEqual(["A: 1", "B: 2"]);
    // Lo dibujado queda fuera del lector, para que no lea dos veces
    expect(container.querySelector("[aria-hidden='true']")).not.toBeNull();
    expect(container.querySelectorAll("[title]")).toHaveLength(2);
  });

  it("las barras son proporcionales al valor más alto", () => {
    const { container } = render(
      <GraficoBarras
        descripcion="Proporción"
        datos={[
          { etiqueta: "A", valor: 1 },
          { etiqueta: "B", valor: 4 },
        ]}
      />,
    );

    const alturas = Array.from(container.querySelectorAll<HTMLElement>("span.bg-solar-500")).map((b) => b.style.height);
    expect(alturas).toEqual(["25%", "100%"]);
  });

  it("muestra un aviso cuando no hay datos, en vez de un gráfico vacío", () => {
    render(<GraficoBarras descripcion="Vacío" datos={[]} />);

    expect(screen.getByText("Sin datos para este rango.")).toBeTruthy();
    expect(screen.queryByRole("figure")).toBeNull();
  });

  it("en horizontal, una etiqueta larga se corta con CSS y el nombre completo queda en el tooltip", () => {
    const nombre = "Constructora Hormigones del Pacífico SAS";
    const { container } = render(
      <GraficoBarras descripcion="Clientes" orientacion="horizontal" tono="neutro" datos={[{ etiqueta: nombre, valor: 1 }]} />,
    );

    const etiqueta = container.querySelector("[data-barra-etiqueta]");
    expect(etiqueta?.className).toMatch(/truncate/);
    expect(container.querySelector("[title]")?.getAttribute("title")).toContain(nombre);
    expect(container.querySelector("span.bg-acero-400")).not.toBeNull();
    expect(container.querySelector("span.bg-solar-500")).toBeNull();
  });

  it("con 12 meses, en tarjeta angosta muestra una etiqueta de cada dos contando desde la más reciente", () => {
    const doceMeses = [
      "ene 26", "feb 26", "mar 26", "abr 26", "may 26", "jun 26",
      "jul 26", "ago 26", "sept 26", "oct 26", "nov 26", "dic 26",
    ].map((etiqueta) => ({ etiqueta, valor: 1 }));
    const { container } = render(<GraficoBarras descripcion="Doce meses" datos={doceMeses} />);

    const siempre = Array.from(container.querySelectorAll("[data-barra-etiqueta='']")).map((e) => e.textContent);
    expect(siempre).toEqual(["feb 26", "abr 26", "jun 26", "ago 26", "oct 26", "dic 26"]);
    // Las otras vuelven en tarjetas anchas (consulta de contenedor)
    const alternas = container.querySelectorAll("[data-barra-etiqueta='alterna']");
    expect(alternas).toHaveLength(6);
    expect(alternas[0].className).toMatch(/invisible/);
    expect(alternas[0].className).toMatch(/@xl:visible/);
  });

  it("con pocas columnas, todas las etiquetas de mes se muestran", () => {
    const tresMeses = [
      { etiqueta: "oct 26", valor: 1 },
      { etiqueta: "nov 26", valor: 2 },
      { etiqueta: "dic 26", valor: 3 },
    ];
    const { container } = render(<GraficoBarras descripcion="Tres meses" datos={tresMeses} />);

    const etiquetas = Array.from(container.querySelectorAll("[data-barra-etiqueta='']")).map((e) => e.textContent);
    expect(etiquetas).toEqual(["oct 26", "nov 26", "dic 26"]);
  });
});

describe("DistribucionEstados", () => {
  const datos = [
    { estado: "cotizada", cantidad: 2 },
    { estado: "despachada", cantidad: 1 },
    { estado: "recibida", cantidad: 1 },
    { estado: "instalada", cantidad: 0 },
  ] as const;

  it("cada estado lleva nombre, cantidad y porcentaje, no solo el color", () => {
    render(<DistribucionEstados descripcion="Por estado" datos={[...datos]} />);

    const figura = screen.getByRole("figure", { name: "Por estado" });
    const filas = within(figura)
      .getAllByRole("term")
      .map((dt) => dt.parentElement?.textContent);
    expect(filas).toEqual(["Cotizada250%", "Despachada125%", "Recibida125%", "Instalada00%"]);
  });

  it("la barra usa los colores de la etiqueta de estado y omite los estados en cero", () => {
    const { container } = render(<DistribucionEstados descripcion="Por estado" datos={[...datos]} />);

    const segmentos = Array.from(container.querySelectorAll<HTMLElement>("[aria-hidden='true'] > span"));
    expect(segmentos.map((s) => s.className)).toEqual(["bg-sky-800", "bg-amber-900", "bg-solar-500"]);
    expect(segmentos.map((s) => s.style.width)).toEqual(["50%", "25%", "25%"]);
  });

  it("sin cotizaciones muestra el aviso", () => {
    render(<DistribucionEstados descripcion="Por estado" datos={datos.map((d) => ({ ...d, cantidad: 0 }))} />);
    expect(screen.getByText("Sin datos para este rango.")).toBeTruthy();
  });
});
