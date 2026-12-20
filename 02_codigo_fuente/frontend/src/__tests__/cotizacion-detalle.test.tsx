/**
 * Descarga de la proforma en Word y Excel (RF-07), desde el detalle de
 * la cotización.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mensajeEnvio, telefonoWhatsapp } from "@/utils/proforma";
import { CotizacionDetallePage } from "@/pages/CotizacionDetallePage";

import { montar } from "./utilidades";

const {
  obtenerCotizacion,
  obtenerProformaWord,
  obtenerProformaExcel,
  editarCondicionesCotizacion,
  editarCantidadMaterial,
  editarPrecioMaterial,
  agregarMaterialCotizacion,
  quitarMaterialCotizacion,
  marcarCotizacionEnviada,
} = vi.hoisted(() => {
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
        cantidad_calculada: 400,
        precio_unitario: "0.35",
      },
    ],
  };
  return {
    obtenerCotizacion: vi.fn(async () => cotizacion),
    obtenerProformaWord: vi.fn(async () => new Blob(["word"])),
    obtenerProformaExcel: vi.fn(async () => new Blob(["excel"])),
    editarCondicionesCotizacion: vi.fn(),
    editarCantidadMaterial: vi.fn(),
    editarPrecioMaterial: vi.fn(),
    agregarMaterialCotizacion: vi.fn(),
    quitarMaterialCotizacion: vi.fn(),
    marcarCotizacionEnviada: vi.fn(),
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
  return {
    ...real,
    obtenerCotizacion,
    obtenerProformaWord,
    obtenerProformaExcel,
    editarCondicionesCotizacion,
    editarCantidadMaterial,
    editarPrecioMaterial,
    agregarMaterialCotizacion,
    quitarMaterialCotizacion,
    marcarCotizacionEnviada,
  };
});
vi.mock("@/services/materiales", () => ({
  listarMateriales: vi.fn(async () => [
    { id: 9, codigo: "PERNO", nombre: "Perno extra", unidad: "u", activo: true, precio_vigente: "0.50", vigente_desde: null },
    { id: 1, codigo: "TORNILLO_M8", nombre: "Tornillo M8", unidad: "unidad", activo: true, precio_vigente: "0.35", vigente_desde: null },
  ]),
}));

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

describe("Volver desde la cotización (revisión del 9 de diciembre)", () => {
  it("vuelve a la pantalla anterior, por ejemplo la confirmación del proyecto", async () => {
    const { router } = montar(<CotizacionDetallePage />, "/generar/5/confirmacion", ["/cotizaciones/:cotizacionId"]);
    await act(async () => {
      await router.navigate("/cotizaciones/7");
    });
    fireEvent.click(await screen.findByRole("button", { name: "← Volver" }));
    expect(await screen.findByText("CONFIRMACION")).toBeTruthy();
  });

  it("abierta directo, vuelve al historial", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    fireEvent.click(await screen.findByRole("button", { name: "← Volver" }));
    expect(await screen.findByText("HISTORIAL")).toBeTruthy();
  });
});

describe("Totales de la cotización (corrida 3 de la E2E)", () => {
  it("el IVA va sin punto decimal: 15 %, no 15.00%", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    expect(await screen.findByText("IVA (15 %)")).toBeTruthy();
    expect(screen.queryByText(/15\.00/)).toBeNull();
  });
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

  it("el mensaje al cliente va de usted, como lo escribe Santi", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    const mensaje = "Estimado/a SolarAndes Instalaciones: adjunto la proforma CT-130-2026 solicitada.";
    const correo = screen.getByText("Enviar por correo") as HTMLAnchorElement;
    const whatsapp = screen.getByText("Enviar por WhatsApp") as HTMLAnchorElement;
    expect(decodeURIComponent(correo.href)).toContain(`body=${mensaje}`);
    expect(decodeURIComponent(whatsapp.href)).toContain(`text=${mensaje}`);
  });

  it("sin número de proforma, el mensaje usa el número de la cotización", () => {
    const sinNumero = { id: 8, numero_proforma: null, cliente_nombre: "Cliente Ejemplo" } as Parameters<typeof mensajeEnvio>[0];
    expect(mensajeEnvio(sinNumero)).toBe("Estimado/a Cliente Ejemplo: adjunto la proforma #8 solicitada.");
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

describe("Corregir la cotización antes de enviarla (pedido de Joseph del 7 de diciembre)", () => {
  const abrir = async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");
  };
  const conCondiciones = async () => ({
    ...(await obtenerCotizacion()),
    plazo_dias: 30,
    validez_dias: 15,
    garantia_anios: 10,
    pagos: [{ nombre: "Anticipo", porcentaje: "100" }],
  });

  it("corrige una cantidad y muestra la que calculó el sistema", async () => {
    const base = await obtenerCotizacion();
    editarCantidadMaterial.mockResolvedValueOnce({
      ...base,
      materiales: [{ ...base.materiales[0], cantidad: 349, cantidad_calculada: 400 }],
    } as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    fireEvent.change(screen.getByLabelText("Cantidad de TORNILLO_M8"), { target: { value: "349" } });
    expect(screen.getByText("El sistema calculó 400")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(editarCantidadMaterial).toHaveBeenCalledWith(7, 1, 349);
    expect(editarCondicionesCotizacion).not.toHaveBeenCalled();
    expect(await screen.findByText(/Cotización corregida/)).toBeTruthy();
    // Ya fuera de la edición, la tabla dice de dónde se apartó
    expect(screen.getByText("349")).toBeTruthy();
    expect(screen.getByText("El sistema calculó 400")).toBeTruthy();
  });

  it("manda solo las condiciones que cambiaron", async () => {
    const cotizacion = await conCondiciones();
    obtenerCotizacion.mockResolvedValueOnce(cotizacion as never);
    editarCondicionesCotizacion.mockResolvedValueOnce({ ...cotizacion, plazo_dias: 45 } as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    fireEvent.change(screen.getByLabelText(/^Plazo/), { target: { value: "45" } });
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(editarCondicionesCotizacion).toHaveBeenCalledWith(7, { plazo_dias: 45 });
  });

  it("agrega un material del catálogo y no ofrece los que ya están", async () => {
    agregarMaterialCotizacion.mockResolvedValueOnce((await obtenerCotizacion()) as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    const selector = (await screen.findByLabelText("Agregar material")) as HTMLSelectElement;
    expect(within(selector).queryByText(/TORNILLO_M8/)).toBeNull();
    fireEvent.change(selector, { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "10" } });
    fireEvent.click(screen.getByText("+ Agregar"));
    expect(screen.getByText("nuevo")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(agregarMaterialCotizacion).toHaveBeenCalledWith(7, 9, 10);
  });

  it("se quitan también los materiales de la fórmula; la logística y el último material no", async () => {
    const base = await obtenerCotizacion();
    const completa = {
      ...base,
      materiales: [
        ...base.materiales,
        { material_id: 9, codigo: "PERNO", nombre: "Perno extra", unidad: "u", cantidad: 10, cantidad_calculada: null, precio_unitario: "0.50" },
        { material_id: 5, codigo: "LOG", nombre: "Logística", unidad: "global", cantidad: 1, cantidad_calculada: 1, precio_unitario: "35.00" },
      ],
    };
    obtenerCotizacion.mockResolvedValueOnce(completa as never);
    quitarMaterialCotizacion.mockResolvedValueOnce(base as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    // El de la fórmula y el agregado a mano; la logística no
    expect(screen.getByLabelText("Quitar TORNILLO_M8")).toBeTruthy();
    expect(screen.getByLabelText("Quitar PERNO")).toBeTruthy();
    expect(screen.queryByLabelText("Quitar LOG")).toBeNull();

    fireEvent.click(screen.getByLabelText("Quitar TORNILLO_M8"));
    expect(screen.queryByLabelText("Cantidad de TORNILLO_M8")).toBeNull();
    // Queda un solo material: ese ya no se puede quitar
    expect((screen.getByLabelText("Quitar PERNO") as HTMLButtonElement).disabled).toBe(true);

    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(quitarMaterialCotizacion).toHaveBeenCalledWith(7, 1);
  });

  it("un material quitado se puede volver a agregar del catálogo", async () => {
    const base = await obtenerCotizacion();
    const conManual = {
      ...base,
      materiales: [
        ...base.materiales,
        { material_id: 9, codigo: "PERNO", nombre: "Perno extra", unidad: "u", cantidad: 10, cantidad_calculada: null, precio_unitario: "0.50" },
      ],
    };
    obtenerCotizacion.mockResolvedValueOnce(conManual as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    // Los dos del catálogo ya están en la propuesta: no hay nada que agregar
    await screen.findByLabelText("Quitar PERNO");
    expect(screen.queryByLabelText("Agregar material")).toBeNull();
    fireEvent.click(screen.getByLabelText("Quitar TORNILLO_M8"));
    const selector = (await screen.findByLabelText("Agregar material")) as HTMLSelectElement;
    expect(within(selector).getByText(/TORNILLO_M8/)).toBeTruthy();
  });

  it("enviar por WhatsApp se confirma, marca la cotización como enviada y ya no se edita", async () => {
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(null);
    const base = await obtenerCotizacion();
    marcarCotizacionEnviada.mockResolvedValueOnce({ ...base, enviada_at: "2026-12-08T15:00:00Z" } as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    const dialogo = screen.getByRole("alertdialog", { name: "¿Enviar la cotización?" });
    await act(async () => fireEvent.click(within(dialogo).getByText("Enviar por WhatsApp")));
    expect(abrirVentana).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/wa\.me\/593991234567/), "_blank", "noreferrer");
    expect(marcarCotizacionEnviada).toHaveBeenCalledWith(7);
    expect(await screen.findByText(/Enviada el .*: ya no se puede corregir\./)).toBeTruthy();
    expect(screen.queryByText("Editar cotización")).toBeNull();
  });

  it("si no se puede marcar como enviada, no abre WhatsApp y sigue editable", async () => {
    const ventana = { close: vi.fn(), opener: {}, location: { href: "" } };
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(ventana as never);
    marcarCotizacionEnviada.mockRejectedValueOnce(new Error("sin red"));
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Enviar por WhatsApp")));
    expect(abrirVentana).toHaveBeenCalledTimes(1);
    expect(ventana.close).toHaveBeenCalled();
    expect(ventana.location.href).toBe("");
    expect(await screen.findByText(/No se pudo marcar la cotización como enviada/)).toBeTruthy();
    expect(screen.getByText("Editar cotización")).toBeTruthy();
    abrirVentana.mockRestore();
  });

  it("marcada como enviada, la pestaña abierta en el clic va a WhatsApp", async () => {
    const ventana = { close: vi.fn(), opener: {}, location: { href: "" } };
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(ventana as never);
    const base = await obtenerCotizacion();
    marcarCotizacionEnviada.mockResolvedValueOnce({ ...base, enviada_at: "2026-12-08T15:00:00Z" } as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    await act(async () => fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Enviar por WhatsApp")));
    expect(ventana.location.href).toMatch(/^https:\/\/wa\.me\/593991234567/);
    expect(ventana.opener).toBeNull();
    expect(ventana.close).not.toHaveBeenCalled();
    abrirVentana.mockRestore();
  });

  it("mientras se edita, los botones de envío no tienen enlace ni se alcanzan con el teclado", async () => {
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    for (const nombre of ["Enviar por correo", "Enviar por WhatsApp"]) {
      const enlace = screen.getByText(nombre) as HTMLAnchorElement;
      expect(enlace.getAttribute("href")).toBeNull();
      expect(enlace.tabIndex).toBe(-1);
    }
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("sin línea de logística no se ofrece el campo; con ella, se corrige el monto", async () => {
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    expect((screen.getByLabelText(/^Logística/).closest("div") as HTMLDivElement).hidden).toBe(true);
    cleanup();

    const base = await obtenerCotizacion();
    const conLog = {
      ...base,
      plazo_dias: 30,
      validez_dias: 15,
      garantia_anios: 10,
      pagos: [{ nombre: "Anticipo", porcentaje: "100" }],
      materiales: [
        ...base.materiales,
        { material_id: 20, codigo: "LOG", nombre: "Logística", unidad: "u", cantidad: 1, cantidad_calculada: 1, precio_unitario: "2000.00" },
      ],
    };
    obtenerCotizacion.mockResolvedValueOnce(conLog as never);
    editarCondicionesCotizacion.mockResolvedValueOnce(conLog as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    const logistica = screen.getByLabelText(/^Logística/) as HTMLInputElement;
    expect((logistica.closest("div") as HTMLDivElement).hidden).toBe(false);
    fireEvent.change(logistica, { target: { value: "2500" } });
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(editarCondicionesCotizacion).toHaveBeenCalledWith(7, { logistica_monto: 2500 });
  });

  it("cancelar el envío no marca nada", async () => {
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByText("Cancelar"));
    expect(marcarCotizacionEnviada).not.toHaveBeenCalled();
    expect(screen.getByText("Editar cotización")).toBeTruthy();
  });
});

describe("Precio unitario y textos de la edición (revisión del 16 de diciembre)", () => {
  const abrir = async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");
  };

  it("el botón Editar cotización está junto a los materiales", async () => {
    await abrir();
    const materiales = screen.getByRole("heading", { name: "Materiales" }).parentElement as HTMLElement;
    expect(within(materiales).getByText("Editar cotización")).toBeTruthy();
  });

  it("corrige el precio unitario con coma, muestra el anterior y el subtotal, y lo manda al guardar", async () => {
    const base = await obtenerCotizacion();
    editarPrecioMaterial.mockResolvedValueOnce({
      ...base,
      materiales: [{ ...base.materiales[0], precio_unitario: "0.40" }],
    } as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    fireEvent.change(screen.getByLabelText("Precio unitario de TORNILLO_M8"), { target: { value: "0,40" } });
    expect(screen.getByText("Antes $ 0,35")).toBeTruthy();
    // 400 x 0,40
    expect(screen.getByText("$ 160,00")).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(editarPrecioMaterial).toHaveBeenCalledWith(7, 1, 0.4);
    expect(editarCantidadMaterial).not.toHaveBeenCalled();
    expect(await screen.findByText(/Cotización corregida/)).toBeTruthy();
  });

  it.each([
    ["0", "Número mayor que 0."],
    ["abc", "Número mayor que 0."],
    ["0,355", "Dos decimales como máximo."],
    ["10000,01", "Máximo $ 10.000,00."],
  ])("un precio de %s no se puede guardar", async (valor, mensaje) => {
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    fireEvent.change(screen.getByLabelText("Precio unitario de TORNILLO_M8"), { target: { value: valor } });
    expect(screen.getByText(mensaje)).toBeTruthy();
    expect((screen.getByText("Guardar cambios") as HTMLButtonElement).disabled).toBe(true);
  });

  it("la logística no tiene precio editable y dice dónde se cambia", async () => {
    const base = await obtenerCotizacion();
    obtenerCotizacion.mockResolvedValueOnce({
      ...base,
      plazo_dias: 30,
      validez_dias: 15,
      garantia_anios: 10,
      pagos: [{ nombre: "Anticipo", porcentaje: "100" }],
      materiales: [
        ...base.materiales,
        { material_id: 20, codigo: "LOG", nombre: "Logística", unidad: "u", cantidad: 1, cantidad_calculada: 1, precio_unitario: "2000.00" },
      ],
    } as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    expect(screen.queryByLabelText("Precio unitario de LOG")).toBeNull();
    expect(screen.getByText("Se cambia en Condiciones, campo Logística")).toBeTruthy();
    expect(screen.queryByText("Arriba, en Logística")).toBeNull();
    // El subtotal de la logística sigue al monto de las condiciones
    fireEvent.change(screen.getByLabelText(/^Logística/), { target: { value: "2500" } });
    expect(screen.getByText("$ 2.500,00")).toBeTruthy();
  });

  it("un material nuevo con otro precio se agrega y después se le corrige el precio", async () => {
    const base = await obtenerCotizacion();
    agregarMaterialCotizacion.mockResolvedValueOnce(base as never);
    editarPrecioMaterial.mockResolvedValueOnce(base as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    fireEvent.change(await screen.findByLabelText("Agregar material"), { target: { value: "9" } });
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "10" } });
    fireEvent.click(screen.getByText("+ Agregar"));
    fireEvent.change(screen.getByLabelText("Precio unitario de PERNO"), { target: { value: "0.75" } });
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(agregarMaterialCotizacion).toHaveBeenCalledWith(7, 9, 10);
    expect(editarPrecioMaterial).toHaveBeenCalledWith(7, 9, 0.75);
    expect(agregarMaterialCotizacion.mock.invocationCallOrder[0]).toBeLessThan(editarPrecioMaterial.mock.invocationCallOrder[0]);
  });

  it("si la propuesta ya se envió desde otra pestaña, muestra el mensaje del backend y recarga la cotización", async () => {
    const base = await obtenerCotizacion();
    const detalle = "La propuesta CT-130-2026 ya se envió al cliente: no se puede corregir.";
    editarPrecioMaterial.mockRejectedValueOnce(
      new AxiosError("409", "ERR_BAD_REQUEST", undefined, undefined, {
        status: 409,
        statusText: "Conflict",
        data: { detail: detalle },
        headers: {},
        config: { headers: new AxiosHeaders() },
      } as never),
    );
    // Lo que devuelve el backend al recargar: ya enviada, con el precio de antes
    obtenerCotizacion.mockResolvedValueOnce(base as never).mockResolvedValueOnce({ ...base, enviada_at: "2026-12-19T10:00:00Z" } as never);
    const llamadas = obtenerCotizacion.mock.calls.length;
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    fireEvent.change(screen.getByLabelText("Precio unitario de TORNILLO_M8"), { target: { value: "0,40" } });
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));

    expect(
      await screen.findByText("La propuesta CT-130-2026 ya se envió al cliente: no se puede corregir. Abajo está la cotización como quedó."),
    ).toBeTruthy();
    // Se recargó: ya no se edita y el precio es el del backend
    // Una al abrir y otra al recargar después del 409
    expect(obtenerCotizacion.mock.calls.length - llamadas).toBe(2);
    expect(screen.queryByText("Guardar cambios")).toBeNull();
    expect(screen.queryByText("Editar cotización")).toBeNull();
    expect(screen.getByText("$ 0,35")).toBeTruthy();
  });

  it("un material nuevo al precio del catálogo no llama a cambiar el precio", async () => {
    agregarMaterialCotizacion.mockResolvedValueOnce((await obtenerCotizacion()) as never);
    await abrir();
    fireEvent.click(screen.getByText("Editar cotización"));
    fireEvent.change(await screen.findByLabelText("Agregar material"), { target: { value: "9" } });
    fireEvent.click(screen.getByText("+ Agregar"));
    await act(async () => fireEvent.click(screen.getByText("Guardar cambios")));
    expect(agregarMaterialCotizacion).toHaveBeenCalledWith(7, 9, 1);
    expect(editarPrecioMaterial).not.toHaveBeenCalled();
  });
});
