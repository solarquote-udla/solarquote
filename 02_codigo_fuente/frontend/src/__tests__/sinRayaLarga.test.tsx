/**
 * Títulos sin raya larga (revisión del 15 de diciembre): "Paso 2: Panel +
 * Inversor" y "Editar cliente: nombre".
 */
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EncabezadoProyecto } from "@/components/EncabezadoProyecto";
import { FormularioCliente } from "@/components/FormularioCliente";

import { PROYECTO } from "./utilidades";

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
});
