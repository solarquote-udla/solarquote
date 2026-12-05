/**
 * Descarga de la proforma en Word y Excel (RF-07), desde el detalle de
 * la cotización.
 */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { telefonoWhatsapp } from "@/utils/proforma";
import { CotizacionDetallePage } from "@/pages/CotizacionDetallePage";

import { montar } from "./utilidades";

const { obtenerCotizacion, obtenerProformaWord, obtenerProformaExcel } = vi.hoisted(() => {
  const cotizacion = {
    id: 7,
    numero_proforma: "CT-130-2026",
    estado: "cotizada",
    cliente_id: null,
    cliente_nombre: "SolarAndes Instalaciones",
    cliente_email: "proyectos@solarandes.ec",
    cliente_telefono: "099 123 4567",
    proyecto_id: null,
    proyecto_nombre: "Planta El Carmen",
    subtotal: "440.00",
    iva_porcentaje: "15.00",
    iva_monto: "66.00",
    total: "506.00",
    created_at: "2026-10-26T15:00:00Z",
    updated_at: "2026-10-26T15:00:00Z",
    items: [{ paneles_largo: 4, paneles_ancho: 3, bloques: 2 }],
    materiales: [
      {
        material_id: 1,
        codigo: "TORNILLO_M8",
        nombre: "Tornillo M8",
        unidad: "unidad",
        cantidad: 400,
        precio_unitario: "0.35",
      },
    ],
  };
  return {
    obtenerCotizacion: vi.fn(async () => cotizacion),
    obtenerProformaWord: vi.fn(async () => new Blob(["word"])),
    obtenerProformaExcel: vi.fn(async () => new Blob(["excel"])),
  };
});

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ usuario: { id: 1, nombre: "Gerente" }, tienePermiso: () => true }),
}));
vi.mock("@/services/planta", () => ({
  obtenerPlanta: vi.fn().mockResolvedValue({
    cotizacion_id: 7,
    proyecto_id: null,
    terreno: null,
    layout: null,
    cambio_despues_de_cotizar: false,
  }),
}));

vi.mock("@/services/cotizaciones", async () => {
  const real = await vi.importActual<typeof import("@/services/cotizaciones")>("@/services/cotizaciones");
  return { ...real, obtenerCotizacion, obtenerProformaWord, obtenerProformaExcel };
});

/** Lo que un clic en el enlace de descarga habría guardado. */
function espiarDescargas(): string[] {
  const nombres: string[] = [];
  URL.createObjectURL = vi.fn(() => "blob:simulado");
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = function () {
    nombres.push(this.download);
  };
  return nombres;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Descarga de la proforma (RF-07)", () => {
  it("descarga el Word con el nombre de la proforma", async () => {
    const descargas = espiarDescargas();
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    fireEvent.click(screen.getByText("Descargar Word"));

    await waitFor(() => expect(obtenerProformaWord).toHaveBeenCalledWith(7));
    await waitFor(() => expect(descargas).toEqual(["Proforma CT-130-2026.docx"]));
  });

  it("descarga el Excel con el nombre de la proforma", async () => {
    const descargas = espiarDescargas();
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    fireEvent.click(screen.getByText("Descargar Excel"));

    await waitFor(() => expect(obtenerProformaExcel).toHaveBeenCalledWith(7));
    await waitFor(() => expect(descargas).toEqual(["Proforma CT-130-2026.xlsx"]));
  });

  it("si la descarga falla, muestra el error sin ocultar el resto de la cotización", async () => {
    espiarDescargas();
    obtenerProformaWord.mockRejectedValueOnce(new Error("falló"));
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    fireEvent.click(screen.getByText("Descargar Word"));

    await screen.findByText("No se pudo descargar la proforma");
    // El resto del detalle sigue visible: el error de descarga no reemplaza la página.
    expect(screen.getByText("SolarAndes Instalaciones")).toBeTruthy();
    expect(screen.getByText("Planta El Carmen")).toBeTruthy();
  });
});

describe('Botón "Enviar cotización" (idea de Anita, 25 de noviembre)', () => {
  it("el enlace de correo lleva el destinatario y el asunto con el número de proforma", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    const enlace = screen.getByText("Enviar por correo") as HTMLAnchorElement;
    expect(enlace.href).toMatch(/^mailto:proyectos@solarandes\.ec\?/);
    expect(decodeURIComponent(enlace.href)).toContain("subject=Cotización CT-130-2026 - HEXtructure");
  });

  it("el enlace de WhatsApp antepone el código de país al celular ecuatoriano", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    const enlace = screen.getByText("Enviar por WhatsApp") as HTMLAnchorElement;
    expect(enlace.href).toMatch(/^https:\/\/wa\.me\/593991234567\?text=/);
  });

  it("sin correo ni teléfono del cliente, los enlaces quedan deshabilitados", async () => {
    obtenerCotizacion.mockResolvedValueOnce({
      id: 8,
      numero_proforma: null,
      estado: "cotizada",
      cliente_id: null,
      cliente_nombre: "Cliente sin contacto",
      cliente_email: null,
      cliente_telefono: null,
      proyecto_id: null,
      proyecto_nombre: null,
      subtotal: null,
      iva_porcentaje: null,
      iva_monto: null,
      total: null,
      created_at: "2026-10-26T15:00:00Z",
      updated_at: "2026-10-26T15:00:00Z",
      items: [],
      materiales: [],
    } as never);
    montar(<CotizacionDetallePage />, "/cotizaciones/8", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("Cliente sin contacto");

    const correo = screen.getByText("Enviar por correo") as HTMLAnchorElement;
    const whatsapp = screen.getByText("Enviar por WhatsApp") as HTMLAnchorElement;
    expect(correo.getAttribute("href")).toBeNull();
    expect(whatsapp.getAttribute("href")).toBeNull();
    expect(correo.getAttribute("aria-disabled")).toBe("true");
    expect(whatsapp.getAttribute("aria-disabled")).toBe("true");
  });

  it.each([
    ["0991234567", "593991234567"],
    ["099 123 4567", "593991234567"],
    ["991234567", "593991234567"],
    ["+593 99 123 4567", "593991234567"],
    ["062612345", "59362612345"],
    ["+1 305 555 0123", "13055550123"],
    ["2612345", null],
    ["12345678", null],
  ])("teléfono %j para WhatsApp: %j", (telefono, esperado) => {
    expect(telefonoWhatsapp(telefono)).toBe(esperado);
  });

  it("un teléfono sin país reconocible deja el botón deshabilitado y dice por qué", async () => {
    const base = await obtenerCotizacion();
    obtenerCotizacion.mockResolvedValueOnce({ ...base, cliente_telefono: "2612345" } as never);
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");
    const whatsapp = screen.getByText("Enviar por WhatsApp") as HTMLAnchorElement;
    expect(whatsapp.getAttribute("href")).toBeNull();
    expect(whatsapp.getAttribute("title")).toMatch(/No se reconoce el país del teléfono del cliente/);
  });
});
