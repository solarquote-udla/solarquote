/**
 * Descarga de la proforma en PDF y Excel (RF-07), desde el detalle de
 * la cotización.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { errorCorreo, telefonoWhatsapp } from "@/utils/proforma";
import { CotizacionDetallePage } from "@/pages/CotizacionDetallePage";

import { montar } from "./utilidades";

const {
  obtenerCotizacion,
  obtenerProformaPdf,
  obtenerProformaExcel,
  editarCondicionesCotizacion,
  editarCantidadMaterial,
  editarPrecioMaterial,
  agregarMaterialCotizacion,
  quitarMaterialCotizacion,
  enviarProformaPorCorreo,
  prepararEnvioWhatsapp,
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
    obtenerProformaPdf: vi.fn(async () => new Blob(["pdf"])),
    obtenerProformaExcel: vi.fn(async () => new Blob(["excel"])),
    editarCondicionesCotizacion: vi.fn(),
    editarCantidadMaterial: vi.fn(),
    editarPrecioMaterial: vi.fn(),
    agregarMaterialCotizacion: vi.fn(),
    quitarMaterialCotizacion: vi.fn(),
    enviarProformaPorCorreo: vi.fn(),
    prepararEnvioWhatsapp: vi.fn(),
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
    obtenerProformaPdf,
    obtenerProformaExcel,
    editarCondicionesCotizacion,
    editarCantidadMaterial,
    editarPrecioMaterial,
    agregarMaterialCotizacion,
    quitarMaterialCotizacion,
    enviarProformaPorCorreo,
  prepararEnvioWhatsapp,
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

  it("abierta directo, vuelve a Consultas > Cotizaciones", async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    fireEvent.click(await screen.findByRole("button", { name: "← Volver" }));
    expect(await screen.findByText("CONSULTA COTIZACIONES")).toBeTruthy();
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
  it("descarga el PDF con el nombre de la proforma", async () => {
    const descargas = espiarDescargas();
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    fireEvent.click(screen.getByText("Descargar PDF"));

    await waitFor(() => expect(obtenerProformaPdf).toHaveBeenCalledWith(7));
    await waitFor(() => expect(descargas).toEqual(["Proforma CT-130-2026.pdf"]));
    // El Word ya no se ofrece (Santi no lo usa): queda el Excel para editar
    expect(screen.queryByText("Descargar Word")).toBeNull();
  });

  it("descarga el Excel con el nombre de la proforma", async () => {
    const descargas = espiarDescargas();
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    fireEvent.click(screen.getByText("Descargar Excel"));

    await waitFor(() => expect(obtenerProformaExcel).toHaveBeenCalledWith(7));
    await waitFor(() => expect(descargas).toEqual(["Proforma CT-130-2026.xlsx"]));
  });

  it("Ver PDF abre la proforma en otra pestaña, sin descargarla", async () => {
    const ventana = { close: vi.fn(), location: { href: "" } };
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(ventana as never);
    URL.createObjectURL = vi.fn(() => "blob:proforma");
    URL.revokeObjectURL = vi.fn();
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    await act(async () => fireEvent.click(screen.getByText("Ver PDF")));

    expect(abrirVentana).toHaveBeenCalledWith("", "_blank");
    expect(obtenerProformaPdf).toHaveBeenCalledWith(7);
    expect(ventana.location.href).toBe("blob:proforma");
    abrirVentana.mockRestore();
  });

  it("si Ver PDF falla, cierra la pestaña y muestra el error", async () => {
    const ventana = { close: vi.fn(), location: { href: "" } };
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(ventana as never);
    obtenerProformaPdf.mockRejectedValueOnce(new Error("falló"));
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    await act(async () => fireEvent.click(screen.getByText("Ver PDF")));

    expect(ventana.close).toHaveBeenCalled();
    expect(await screen.findByText("No se pudo abrir la proforma")).toBeTruthy();
    abrirVentana.mockRestore();
  });

  it("si la descarga falla, muestra el error sin ocultar el resto de la cotización", async () => {
    espiarDescargas();
    obtenerProformaPdf.mockRejectedValueOnce(new Error("falló"));
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");

    fireEvent.click(screen.getByText("Descargar PDF"));

    await screen.findByText("No se pudo descargar la proforma");
    // El resto del detalle sigue visible: el error de descarga no reemplaza la página.
    expect(screen.getByText("SolarAndes Instalaciones")).toBeTruthy();
    expect(screen.getByText("Planta El Carmen")).toBeTruthy();
  });
});

/** Error de axios con el detail del backend */
const errorApi = (status: number, detail: string) =>
  new AxiosError(String(status), "ERR_BAD_RESPONSE", undefined, undefined, {
    status,
    statusText: "",
    data: { detail },
    headers: {},
    config: { headers: new AxiosHeaders() },
  } as never);

describe("Enviar la proforma por correo y WhatsApp (revisión del 16 de diciembre)", () => {
  const abrir = async () => {
    montar(<CotizacionDetallePage />, "/cotizaciones/7", ["/cotizaciones/:cotizacionId"]);
    await screen.findByText("SolarAndes Instalaciones");
  };
  const enviada = async () => ({ ...(await obtenerCotizacion()), enviada_at: "2026-12-20T15:00:00Z" });

  it("por correo: sale el del cliente, avisa que ya no se corrige y lo envía el servidor", async () => {
    enviarProformaPorCorreo.mockResolvedValueOnce((await enviada()) as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por correo"));
    const dialogo = screen.getByRole("dialog", { name: "Enviar la proforma por correo" });
    expect((within(dialogo).getByLabelText("Correo del cliente") as HTMLInputElement).value).toBe("proyectos@solarandes.ec");
    expect(within(dialogo).getByText("Después de enviarla ya no se puede corregir.")).toBeTruthy();

    await act(async () => fireEvent.click(within(dialogo).getByText("Enviar correo")));
    // El mismo correo del cliente no se manda: el backend usa el registrado
    expect(enviarProformaPorCorreo).toHaveBeenCalledWith(7, undefined);
    expect(await screen.findByText("Proforma enviada en PDF a proyectos@solarandes.ec.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText(/Enviada el .*: ya no se puede corregir\./)).toBeTruthy();
    expect(screen.queryByText("Editar cotización")).toBeNull();
  });

  it("por correo a otra dirección, y con un correo mal escrito no envía", async () => {
    enviarProformaPorCorreo.mockResolvedValueOnce((await enviada()) as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por correo"));
    const campo = screen.getByLabelText("Correo del cliente");
    fireEvent.change(campo, { target: { value: "compras@otra" } });
    await act(async () => fireEvent.click(screen.getByText("Enviar correo")));
    expect(screen.getByText("Revisa el correo: falta la @ o el dominio.")).toBeTruthy();
    expect(enviarProformaPorCorreo).not.toHaveBeenCalled();

    fireEvent.change(campo, { target: { value: " compras@otra.ec " } });
    await act(async () => fireEvent.click(screen.getByText("Enviar correo")));
    expect(enviarProformaPorCorreo).toHaveBeenCalledWith(7, "compras@otra.ec");
  });

  it.each([
    [422, "El cliente no tiene correo registrado: agrégalo en Clientes o escribe uno para este envío."],
    [502, "No se pudo enviar el correo. Inténtalo de nuevo en unos minutos."],
    [503, "El envío por correo no está configurado en el servidor."],
  ])("si el servidor responde %i, el mensaje queda en el diálogo y no se marca nada", async (status, detail) => {
    enviarProformaPorCorreo.mockRejectedValueOnce(errorApi(status, detail));
    await abrir();
    fireEvent.click(screen.getByText("Enviar por correo"));
    await act(async () => fireEvent.click(screen.getByText("Enviar correo")));
    const dialogo = screen.getByRole("dialog", { name: "Enviar la proforma por correo" });
    expect(within(dialogo).getByRole("alert").textContent).toBe(detail);
    expect((within(dialogo).getByText("Enviar correo") as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("Editar cotización")).toBeTruthy();
  });

  it("un cliente sin correo deja escribir uno para este envío", async () => {
    obtenerCotizacion.mockResolvedValueOnce({ ...(await obtenerCotizacion()), cliente_email: null } as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por correo"));
    expect((screen.getByLabelText("Correo del cliente") as HTMLInputElement).value).toBe("");
    expect(screen.getByText("El cliente no tiene correo registrado: escribe uno para este envío.")).toBeTruthy();
  });

  it("por WhatsApp: la pestaña abierta en el clic va al enlace que arma el servidor", async () => {
    const ventana = { close: vi.fn(), opener: {}, location: { href: "" } };
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(ventana as never);
    prepararEnvioWhatsapp.mockResolvedValueOnce({
      enlace: "https://backend/api/proformas/abc",
      vence: "2027-01-04T04:59:59Z",
      mensaje: "Estimado/a SolarAndes Instalaciones: adjunto la proforma CT-130-2026 solicitada.",
      telefono: "593991234567",
      whatsapp_url: "https://wa.me/593991234567?text=hola",
      cotizacion: await enviada(),
    } as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    const dialogo = screen.getByRole("dialog", { name: "Enviar la proforma por WhatsApp" });
    expect(within(dialogo).getByText("Se abre el chat del 099 123 4567.")).toBeTruthy();
    await act(async () => fireEvent.click(within(dialogo).getByText("Abrir WhatsApp")));

    expect(prepararEnvioWhatsapp).toHaveBeenCalledWith(7);
    expect(ventana.location.href).toBe("https://wa.me/593991234567?text=hola");
    expect(ventana.opener).toBeNull();
    expect(await screen.findByText(/Se abrió WhatsApp con el enlace de la proforma\. Funciona hasta el /)).toBeTruthy();
    expect(screen.queryByText("Editar cotización")).toBeNull();
    abrirVentana.mockRestore();
  });

  it("por WhatsApp con un número sin país avisa que se elige el chat", async () => {
    obtenerCotizacion.mockResolvedValueOnce({ ...(await obtenerCotizacion()), cliente_telefono: "2612345" } as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    expect(screen.getByText("No se reconoce el número del cliente: WhatsApp te va a pedir que elijas el chat.")).toBeTruthy();
  });

  it("si la proforma ya venció, cierra la pestaña y muestra el motivo", async () => {
    const ventana = { close: vi.fn(), opener: {}, location: { href: "" } };
    const abrirVentana = vi.spyOn(window, "open").mockReturnValue(ventana as never);
    prepararEnvioWhatsapp.mockRejectedValueOnce(errorApi(409, "La proforma venció el 4 de enero de 2027. Haz una cotización nueva para enviarla."));
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    await act(async () => fireEvent.click(screen.getByText("Abrir WhatsApp")));
    expect(ventana.close).toHaveBeenCalled();
    expect(ventana.location.href).toBe("");
    expect(screen.getByRole("alert").textContent).toMatch(/La proforma venció/);
    expect(screen.getByText("Editar cotización")).toBeTruthy();
    abrirVentana.mockRestore();
  });

  it("ya enviada se puede reenviar, sin el aviso de que ya no se corrige", async () => {
    obtenerCotizacion.mockResolvedValueOnce((await enviada()) as never);
    await abrir();
    fireEvent.click(screen.getByText("Enviar por correo"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.queryByText("Después de enviarla ya no se puede corregir.")).toBeNull();
  });

  it("cancelar no envía nada, y mientras se edita los botones están deshabilitados", async () => {
    await abrir();
    fireEvent.click(screen.getByText("Enviar por WhatsApp"));
    fireEvent.click(within(screen.getByRole("dialog")).getByText("Cancelar"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(prepararEnvioWhatsapp).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("Editar cotización"));
    for (const nombre of ["Enviar por correo", "Enviar por WhatsApp"]) {
      expect((screen.getByText(nombre) as HTMLButtonElement).disabled).toBe(true);
    }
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
    [null, null],
  ])("teléfono %j para WhatsApp: %j (la misma regla del backend)", (telefono, esperado) => {
    expect(telefonoWhatsapp(telefono)).toBe(esperado);
  });

  it.each([
    ["", "Escribe el correo al que va la proforma."],
    ["sin-arroba", "Revisa el correo: falta la @ o el dominio."],
    ["a@b.ec", null],
  ])("correo %j: %j", (valor, esperado) => {
    expect(errorCorreo(valor)).toBe(esperado);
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
