/**
 * Títulos sin raya larga, que suenan a texto generado: "Paso 2: Panel +
 * Inversor", "Editar cliente: nombre" y el rango de fechas del historial
 * de precios.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EncabezadoProyecto } from "@/components/EncabezadoProyecto";
import { FormularioCliente } from "@/components/FormularioCliente";
import { PreciosPage } from "@/pages/PreciosPage";

import { montar, PROYECTO } from "./utilidades";

vi.mock("@/services/materiales", () => ({
  listarMateriales: vi.fn(async () => [
    { id: 1, codigo: "VAR1650", nombre: "Varilla 1650mm", unidad: "u", precio_vigente: "7.20", vigente_desde: "2026-12-01T12:00:00Z", activo: true },
  ]),
  actualizarPrecio: vi.fn(),
  obtenerHistorialPrecios: vi.fn(async () => [
    { id: 2, material_id: 1, precio: "7.20", vigente_desde: "2026-12-01T12:00:00Z", vigente_hasta: null },
    { id: 1, material_id: 1, precio: "6.90", vigente_desde: "2026-11-01T12:00:00Z", vigente_hasta: "2026-12-01T12:00:00Z" },
  ]),
}));

afterEach(cleanup);

describe("títulos sin raya larga", () => {
  it("el encabezado del asistente dice «Paso 2: Panel + Inversor»", () => {
    render(
      <MemoryRouter>
        <EncabezadoProyecto paso={2} proyecto={PROYECTO as never} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Paso 2: Panel + Inversor")).toBeTruthy();
    expect(screen.queryByText(/—/)).toBeNull();
  });

  it("al editar un cliente el título dice «Editar cliente: nombre»", () => {
    const cliente = { id: 9, nombre: "Solar SA", identificacion: "1710034065001", tipo_identificacion: "ruc", email: "solar@example.com", telefono: "0991234567", activo: true };
    render(
      <MemoryRouter>
        <FormularioCliente cliente={cliente as never} onGuardado={vi.fn()} onCancelar={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Editar cliente: Solar SA")).toBeTruthy();
  });

  it("el historial de precios dice «desde … hasta …» o «desde … (vigente)»", async () => {
    montar(<PreciosPage />, "/configuracion/precios", ["/configuracion/precios"]);
    await screen.findByText("Varilla 1650mm");
    await act(async () => fireEvent.click(screen.getByText("Ver historial")));
    const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-EC", { year: "numeric", month: "short", day: "numeric" });
    expect(screen.getByText(`desde ${fecha("2026-12-01T12:00:00Z")} (vigente)`)).toBeTruthy();
    expect(screen.getByText(`desde ${fecha("2026-11-01T12:00:00Z")} hasta ${fecha("2026-12-01T12:00:00Z")}`)).toBeTruthy();
    const vigente = screen.getByText(`desde ${fecha("2026-12-01T12:00:00Z")} (vigente)`);
    expect(vigente.closest("ul")?.textContent).not.toMatch(/—/);
  });
});
