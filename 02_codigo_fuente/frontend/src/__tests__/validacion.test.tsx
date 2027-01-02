/**
 * Validación de materiales: despacho en planta (RF-14), recepción en
 * terreno (RF-15) y seguimiento de la propuesta (RF-16).
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DespachoPage } from "@/pages/DespachoPage";
import { RecepcionPage } from "@/pages/RecepcionPage";
import { SeguimientoPage } from "@/pages/SeguimientoPage";
import * as servicio from "@/services/validacion";
import type { MaterialAValidar, Validacion } from "@/types/api";

import { montar } from "./utilidades";

const permisos = vi.hoisted(() => ({ lista: ["despacho", "recepcion", "historial"] }));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 1, nombre: "Operario" },
    tienePermiso: (...pedidos: string[]) => pedidos.some((p) => permisos.lista.includes(p)),
  }),
}));
vi.mock("@/services/validacion", async (original) => ({
  ...(await original<typeof import("@/services/validacion")>()),
  listarPorDespachar: vi.fn(async () => [
    {
      cotizacion_id: 1,
      numero_proforma: "CT-024-2026",
      cliente_nombre: "Hacienda San Pablo",
      proyecto_nombre: "San Pablo",
      estado: "cotizada",
      created_at: "2026-10-20T10:00:00Z",
      fecha_despacho: null,
      falta_despachar: false,
    },
  ]),
  listarPorRecibir: vi.fn(async () => [
    {
      cotizacion_id: 1,
      numero_proforma: "CT-024-2026",
      cliente_nombre: "Hacienda San Pablo",
      proyecto_nombre: "San Pablo",
      estado: "despachada",
      created_at: "2026-10-20T10:00:00Z",
      fecha_despacho: "2026-10-22T10:00:00Z",
      falta_despachar: true,
    },
  ]),
  obtenerValidacion: vi.fn(),
  contarVarillas: vi.fn(),
  confirmarDespacho: vi.fn(),
  confirmarRecepcion: vi.fn(),
  marcarInstalada: vi.fn(),
  obtenerFoto: vi.fn(async () => new Blob(["png"])),
  obtenerReporteRecepcion: vi.fn(),
}));

const MATERIALES: MaterialAValidar[] = [
  { material_id: 10, codigo: "VAR1650", nombre: "Varilla 1650 mm", cantidad: 352, se_cuenta: true },
  { material_id: 11, codigo: "VAR1350", nombre: "Varilla 1350 mm", cantidad: 374, se_cuenta: true },
  { material_id: 12, codigo: "CLAMP_F", nombre: "Clamp final", cantidad: 120, se_cuenta: false },
  { material_id: 13, codigo: "LOG", nombre: "Logística", cantidad: 1, se_cuenta: false },
].map((m) => ({
  ...m,
  unidad: "u",
  se_despacha: m.codigo !== "LOG",
  se_recibe: m.codigo !== "LOG",
  despachada: 0,
  falta_despachar: m.codigo === "LOG" ? 0 : m.cantidad,
  recibida: 0,
  por_recibir: 0,
  completo: false,
}));

/** Los materiales después de despachar y recibir estas cantidades */
const conDespachadas = (
  enviadas: Record<string, number>,
  recibidas: Record<string, number> = {},
): MaterialAValidar[] =>
  MATERIALES.map((m) => {
    const despachada = enviadas[m.codigo] ?? 0;
    const recibida = recibidas[m.codigo] ?? 0;
    return {
      ...m,
      despachada,
      falta_despachar: m.se_despacha ? Math.max(0, m.cantidad - despachada) : 0,
      recibida,
      por_recibir: m.se_recibe ? Math.max(0, despachada - recibida) : 0,
      completo: recibida >= Math.max(m.cantidad, despachada),
    };
  });
const DESPACHADOS = conDespachadas({ VAR1650: 350, VAR1350: 374, CLAMP_F: 120 });

const etapas = (alcanzadas: number) =>
  (["cotizada", "despachada", "recibida", "instalada"] as const).map((estado, i) => ({
    estado,
    alcanzado: i < alcanzadas,
    fecha: i < alcanzadas ? `2026-10-2${i}T10:00:00Z` : null,
    responsable: i < alcanzadas ? ["Santiago", "Jorge Vela", "Ing. Pérez", "Santiago"][i] : null,
  }));

const DESPACHO = {
  numero: 1,
  encargado: "Jorge Vela",
  destino: "San Pablo",
  justificacion: "Dos varillas con fallas",
  registrado_por: "Operario",
  created_at: "2026-10-21T10:00:00Z",
  items: [
    {
      material_id: 10,
      codigo: "VAR1650",
      nombre: "Varilla 1650 mm",
      cantidad_cotizada: 352,
      cantidad_previa: 0,
      cantidad_despachada: 350,
      conteo_ia: 348,
      diferencia: -2,
    },
    {
      material_id: 11,
      codigo: "VAR1350",
      nombre: "Varilla 1350 mm",
      cantidad_cotizada: 374,
      cantidad_previa: 0,
      cantidad_despachada: 374,
      conteo_ia: null,
      diferencia: 0,
    },
    {
      material_id: 12,
      codigo: "CLAMP_F",
      nombre: "Clamp final",
      cantidad_cotizada: 120,
      cantidad_previa: 0,
      cantidad_despachada: 120,
      conteo_ia: null,
      diferencia: 0,
    },
  ],
  fotos: [{ id: 5, nombre_archivo: "lote.jpg", material_id: 10, conteo_ia: 348 }],
  con_diferencias: true,
};

const RECEPCION = {
  numero: 1,
  recibido_por: "Ing. Pérez",
  observaciones: "Reposición en el próximo despacho.",
  registrado_por: "Operario",
  created_at: "2026-10-22T10:00:00Z",
  fotos: [],
  guia: null,
  revisados: 2,
  diferencias: 1,
  pendientes: 1,
  items: [
    {
      material_id: 10,
      codigo: "VAR1650",
      nombre: "Varilla 1650 mm",
      cantidad_esperada: 350,
      cantidad_recibida: 342,
      estado: "diferencia" as const,
      observacion: "8 dobladas",
      diferencia: -8,
    },
    {
      material_id: 11,
      codigo: "VAR1350",
      nombre: "Varilla 1350 mm",
      cantidad_esperada: 374,
      cantidad_recibida: 374,
      estado: "ok" as const,
      observacion: null,
      diferencia: 0,
    },
    {
      material_id: 12,
      codigo: "CLAMP_F",
      nombre: "Clamp final",
      cantidad_esperada: 120,
      cantidad_recibida: null,
      estado: "pendiente" as const,
      observacion: null,
      diferencia: null,
    },
  ],
};

const VALIDACION = (cambios: Partial<Validacion> = {}): Validacion => ({
  cotizacion_id: 1,
  numero_proforma: "CT-024-2026",
  cliente_nombre: "Hacienda San Pablo",
  proyecto_nombre: "San Pablo",
  estado: "cotizada",
  created_at: "2026-10-20T10:00:00Z",
  materiales: MATERIALES,
  destino_sugerido: null,
  despachos: [],
  recepciones: [],
  linea_tiempo: etapas(1),
  ...cambios,
});

const errorApi = (status: number, detail: string) =>
  new AxiosError(String(status), "ERR", undefined, undefined, {
    status,
    data: { detail },
    statusText: "",
    headers: {},
    config: { headers: new AxiosHeaders() },
  });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  permisos.lista = ["despacho", "recepcion", "historial"];
});

const fila = (codigo: string) => screen.getByTestId(`fila-${codigo}`);

// Despacho (RF-14)

async function abrirDespacho(v = VALIDACION()) {
  vi.mocked(servicio.obtenerValidacion).mockResolvedValue(v);
  const montado = montar(<DespachoPage />, "/validacion/despacho/1", [
    "/validacion/despacho",
    "/validacion/despacho/:cotizacionId",
  ]);
  await screen.findByText("MATERIALES DEL LOTE");
  return montado;
}

const despachada = (codigo: string) => screen.getByLabelText(`Despachada ${codigo}`) as HTMLInputElement;
const enviarTodo = (...codigos: string[]) => {
  for (const codigo of codigos.length ? codigos : ["VAR1650", "VAR1350", "CLAMP_F"]) {
    fireEvent.click(screen.getByLabelText(`Enviar todo ${codigo}`));
  }
};
const botonDespachar = () => screen.getByText("Confirmar despacho") as HTMLButtonElement;


describe("Despacho en planta", () => {
  it("el lote trae todos los materiales menos la logística, sin nada marcado", async () => {
    await abrirDespacho();
    expect(screen.getAllByText("Hacienda San Pablo").length).toBeGreaterThan(0);
    // Santiago (30/12): salen todos los materiales, y cada uno se confirma a mano
    for (const codigo of ["VAR1650", "VAR1350", "CLAMP_F"]) expect(despachada(codigo).value).toBe("");
    expect(screen.queryByLabelText("Despachada LOG")).toBeNull();
    expect(within(fila("CLAMP_F")).getByText("Falta enviar 120")).toBeTruthy();
    // La IA solo cuenta varillas
    const opciones = within(screen.getByLabelText("Material de la foto")).getAllByRole("option");
    expect(opciones.map((o) => o.textContent)).toEqual(["VAR1650 · Varilla 1650 mm", "VAR1350 · Varilla 1350 mm"]);
    expect(botonDespachar().title).toBe("Escribe cuánto se envía de al menos un material.");
    enviarTodo();
    expect(screen.getByText("Encargado de empaque y calidad")).toBeTruthy();
    expect(screen.queryByPlaceholderText("Nombre y apellido")).toBeNull();
    // El destino se propone con el proyecto
    const destino = screen.getByPlaceholderText("Proyecto o dirección de entrega") as HTMLInputElement;
    expect(destino.value).toBe("San Pablo");
    expect(botonDespachar().disabled).toBe(false);
    fireEvent.change(destino, { target: { value: " " } });
    expect(botonDespachar().disabled).toBe(true);
  });

  it("la lista no pide nada hasta que se busque o se elijan fechas", async () => {
    await abrirDespacho();
    expect(screen.getByText("Busca una cotización o elige un rango de fechas.")).toBeTruthy();
    expect(servicio.listarPorDespachar).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Desde"), { target: { value: "2026-10-20" } });
    fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "2026-10-01" } });
    expect(screen.getByText("La fecha Desde es posterior a Hasta.")).toBeTruthy();
    expect(servicio.listarPorDespachar).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Hasta"), { target: { value: "2026-10-31" } });
    expect(await screen.findByRole("link", { name: /CT-024-2026/ })).toBeTruthy();
    expect(servicio.listarPorDespachar).toHaveBeenLastCalledWith({
      buscar: undefined,
      desde: "2026-10-20",
      hasta: "2026-10-31",
    });
  });

  it("una cantidad distinta a la cotizada exige justificación", async () => {
    await abrirDespacho();
    enviarTodo();
    fireEvent.change(despachada("VAR1650"), { target: { value: "350" } });
    expect(botonDespachar().disabled).toBe(true);
    expect(screen.getByText(/escribe la justificación/)).toBeTruthy();
    expect(within(fila("VAR1650")).getByText("Falta enviar 2")).toBeTruthy();
    expect(within(fila("VAR1350")).getByText("✓ Completo")).toBeTruthy();
    expect(screen.getByText(/Falta enviar: 2 VAR1650\./)).toBeTruthy();
    const justificacion = screen.getByPlaceholderText(/Por qué sale una cantidad distinta/);
    expect(justificacion.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(justificacion.getAttribute("aria-describedby") ?? "")?.textContent).toMatch(
      /Falta enviar: 2 VAR1650/,
    );

    fireEvent.change(justificacion, {
      target: { value: "Dos con fallas" },
    });
    expect(botonDespachar().disabled).toBe(false);
    expect(justificacion.getAttribute("aria-invalid")).toBeNull();
    expect(despachada("VAR1650").getAttribute("aria-invalid")).toBeNull();

    fireEvent.change(despachada("VAR1650"), { target: { value: "-3" } });
    expect(botonDespachar().disabled).toBe(true);
    expect(despachada("VAR1650").getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(despachada("VAR1650").getAttribute("aria-describedby") ?? "")?.textContent,
    ).toMatch(/números enteros/);
  });

  it("avisa cuánto falta de lo que se deja vacío y cuánto va de más", async () => {
    await abrirDespacho();
    enviarTodo("VAR1650");
    fireEvent.change(despachada("VAR1350"), { target: { value: "380" } });
    expect(screen.getByText(/Falta enviar: 120 CLAMP_F\. Queda pendiente para otro despacho/)).toBeTruthy();
    expect(screen.getByText(/Va de más: 6 VAR1350\./)).toBeTruthy();
    expect(within(fila("VAR1350")).getByText("6 de más")).toBeTruthy();
  });

  it("un lote incompleto muestra solo lo que falta y registra el despacho 2", async () => {
    vi.mocked(servicio.confirmarDespacho).mockResolvedValue(VALIDACION({ estado: "despachada" }));
    await abrirDespacho(
      VALIDACION({
        estado: "despachada",
        materiales: conDespachadas({ VAR1650: 352, VAR1350: 354 }),
        despachos: [DESPACHO],
        destino_sugerido: "Cayambe",
      }),
    );
    expect(screen.getByText("Este lote no salió completo")).toBeTruthy();
    expect(screen.queryByTestId("fila-VAR1650")).toBeNull();
    expect(within(fila("VAR1350")).getByText("354")).toBeTruthy();
    expect(within(fila("VAR1350")).getByText("Falta enviar 20")).toBeTruthy();

    enviarTodo("VAR1350", "CLAMP_F");
    await act(async () => fireEvent.click(botonDespachar()));
    const [, datos] = vi.mocked(servicio.confirmarDespacho).mock.calls[0];
    expect(datos.numero).toBe(2);
    expect(datos.items.map((i) => [i.material_id, i.cantidad_despachada])).toEqual([[11, 20], [12, 120]]);
  });

  it("si no quedan varillas por enviar no pide fotos", async () => {
    await abrirDespacho(
      VALIDACION({ estado: "despachada", materiales: conDespachadas({ VAR1650: 352, VAR1350: 374 }), despachos: [DESPACHO] }),
    );
    expect(screen.queryByText("FOTOS DEL LOTE")).toBeNull();
    expect(despachada("CLAMP_F").value).toBe("");
  });

  it("el conteo de la IA llena la cantidad despachada del material de la foto", async () => {
    vi.mocked(servicio.contarVarillas)
      .mockResolvedValueOnce({ cantidad: 200, confianza: 0.9, advertencias: [] })
      .mockResolvedValueOnce({ cantidad: 148, confianza: 0.6, advertencias: ["Esquina en sombra."] });
    await abrirDespacho();

    const foto = (nombre: string) => new File([new Uint8Array(10)], nombre, { type: "image/jpeg" });
    await act(async () =>
      fireEvent.change(screen.getByTestId("foto-lote"), { target: { files: [foto("lote-1.jpg")] } }),
    );
    await waitFor(() => expect(despachada("VAR1650").value).toBe("200"));
    await act(async () =>
      fireEvent.change(screen.getByTestId("foto-lote"), { target: { files: [foto("lote-2.jpg")] } }),
    );
    await waitFor(() => expect(despachada("VAR1650").value).toBe("348"));

    expect(screen.getByText("Esquina en sombra.")).toBeTruthy();
    expect(screen.getByText(/IA: 148 varillas · confianza 60 %/)).toBeTruthy();
    expect(vi.mocked(servicio.contarVarillas)).toHaveBeenCalledWith(1, expect.any(File));
    // 348 ≠ 352: la diferencia pide justificación
    expect(botonDespachar().disabled).toBe(true);
  });

  it("si la IA no está disponible la foto queda como evidencia y la cantidad no cambia", async () => {
    vi.mocked(servicio.contarVarillas).mockRejectedValue(errorApi(503, "El conteo con IA no está configurado."));
    await abrirDespacho();
    await act(async () =>
      fireEvent.change(screen.getByTestId("foto-lote"), {
        target: { files: [new File([new Uint8Array(10)], "lote.png")] },
      }),
    );
    expect(await screen.findByText(/no está configurado\. La foto queda como evidencia/)).toBeTruthy();
    expect(despachada("VAR1650").value).toBe("");
  });

  it("rechaza archivos que no son fotos sin llamar a la IA", async () => {
    await abrirDespacho();
    fireEvent.change(screen.getByTestId("foto-lote"), { target: { files: [new File(["%PDF"], "lote.pdf")] } });
    expect(screen.getByRole("alert").textContent).toContain("JPG o PNG");
    expect(servicio.contarVarillas).not.toHaveBeenCalled();
  });

  it("confirma una sola vez con cantidades, trazabilidad y fotos, y abre el seguimiento", async () => {
    vi.mocked(servicio.contarVarillas).mockResolvedValue({ cantidad: 352, confianza: 0.9, advertencias: [] });
    vi.mocked(servicio.confirmarDespacho).mockResolvedValue(VALIDACION({ estado: "despachada" }));
    await abrirDespacho();
    const archivo = new File([new Uint8Array(10)], "lote.jpg");
    await act(async () => fireEvent.change(screen.getByTestId("foto-lote"), { target: { files: [archivo] } }));
    await waitFor(() => expect(screen.getByText(/IA: 352 varillas/)).toBeTruthy());
    enviarTodo("VAR1350", "CLAMP_F");

    await act(async () => {
      fireEvent.click(botonDespachar());
      fireEvent.click(botonDespachar());
    });

    expect(servicio.confirmarDespacho).toHaveBeenCalledOnce();
    const [id, datos, fotos] = vi.mocked(servicio.confirmarDespacho).mock.calls[0];
    expect(id).toBe(1);
    expect(datos).toEqual(expect.objectContaining({ numero: 1, destino: "San Pablo", justificacion: null }));
    expect(datos).not.toHaveProperty("fabricado_por");
    expect(datos.items).toEqual([
      { material_id: 10, cantidad_despachada: 352, conteo_ia: 352 },
      { material_id: 11, cantidad_despachada: 374, conteo_ia: null },
      { material_id: 12, cantidad_despachada: 120, conteo_ia: null },
    ]);
    expect(datos.fotos).toEqual([{ material_id: 10, conteo_ia: 352 }]);
    expect(fotos).toEqual([archivo]);
    expect(await screen.findByText("SEGUIMIENTO")).toBeTruthy();
  });

  it("muestra el error del servidor y permite reintentar", async () => {
    vi.mocked(servicio.confirmarDespacho).mockRejectedValue(errorApi(409, "La propuesta ya está despachada."));
    await abrirDespacho();
    enviarTodo();
    await act(async () => fireEvent.click(botonDespachar()));
    expect(screen.getByRole("alert").textContent).toContain("ya está despachada");
    expect(botonDespachar().disabled).toBe(false);
  });

  it("un lote ya despachado enlaza a su reporte en lugar del formulario", async () => {
    vi.mocked(servicio.obtenerValidacion).mockResolvedValue(
      VALIDACION({
        estado: "despachada",
        materiales: conDespachadas({ VAR1650: 352, VAR1350: 374, CLAMP_F: 120 }),
        despachos: [DESPACHO],
      }),
    );
    montar(<DespachoPage />, "/validacion/despacho/1", ["/validacion/despacho/:cotizacionId"]);
    expect((await screen.findByText("Ver el reporte de despacho")).closest("a")?.getAttribute("href")).toBe(
      "/validacion/seguimiento/1",
    );
    expect(screen.queryByText("Confirmar despacho")).toBeNull();
    // La hora ya termina en punto ("a. m."): no debe quedar "a. m.."
    expect(screen.getByText(/Este lote ya se despachó el/).textContent).not.toMatch(/\.\.$/);
  });
});

// Recepción (RF-15)

async function abrirRecepcion(materiales = DESPACHADOS, cambios: Partial<Validacion> = {}) {
  vi.mocked(servicio.obtenerValidacion).mockResolvedValue(
    VALIDACION({ estado: "despachada", materiales, despachos: [DESPACHO], linea_tiempo: etapas(2), ...cambios }),
  );
  montar(<RecepcionPage />, "/validacion/recepcion/1", ["/validacion/recepcion/:cotizacionId"]);
  await screen.findByText("Checklist de materiales");
}

const llegoTodo = (...codigos: string[]) =>
  codigos.forEach((codigo) => fireEvent.click(screen.getByLabelText(`Llegó todo ${codigo}`)));
const llegaron = (codigo: string, cantidad: string) =>
  fireEvent.change(screen.getByLabelText(`Recibidas ${codigo}`), { target: { value: cantidad } });
const estadoDe = (codigo: string) => screen.getByTestId(`estado-${codigo}`).textContent;
const botonRecibir = () => screen.getByText("Generar reporte de recepción") as HTMLButtonElement;

function subirGuia() {
  const guia = new File([new Uint8Array(10)], "guia-firmada.jpg", { type: "image/jpeg" });
  fireEvent.change(screen.getByTestId("foto-guia"), { target: { files: [guia] } });
  return guia;
}

describe("Recepción en terreno", () => {
  it("muestra cotizadas, despachadas y recibidas, y el estado lo pone el sistema", async () => {
    await abrirRecepcion();
    // VAR1650: cotizadas 352, salieron 350
    expect(within(fila("VAR1650")).getByText("352")).toBeTruthy();
    expect(within(fila("VAR1650")).getByText("350")).toBeTruthy();
    expect(screen.queryByTestId("fila-LOG")).toBeNull();
    expect(screen.queryByRole("group", { name: /^Estado de/ })).toBeNull();
    for (const codigo of ["VAR1650", "VAR1350", "CLAMP_F"]) expect(estadoDe(codigo)).toBe("Pendiente");
    expect(screen.getByText("3 de 3")).toBeTruthy();

    llegoTodo("VAR1350");
    expect(estadoDe("VAR1350")).toBe("OK");
    expect(screen.getByText("2 de 3")).toBeTruthy();
  });

  it("no queda en OK si en planta falta despachar, aunque llegue todo lo que salió (Santiago, 30/12)", async () => {
    await abrirRecepcion();
    llegoTodo("VAR1650");
    expect(estadoDe("VAR1650")).toBe("Pendiente");
    expect(within(fila("VAR1650")).getByText("Falta despachar 2")).toBeTruthy();
  });

  it("un material que no salió de planta no se puede recibir", async () => {
    await abrirRecepcion(conDespachadas({ VAR1650: 352, VAR1350: 374 }));
    expect(screen.queryByLabelText("Recibidas CLAMP_F")).toBeNull();
    expect(within(fila("CLAMP_F")).getByText("Falta despachar 120")).toBeTruthy();
    expect(estadoDe("CLAMP_F")).toBe("Pendiente");
  });

  it("las cantidades llevan punto de miles (corrida 3 de la E2E)", async () => {
    await abrirRecepcion(conDespachadas({ VAR1650: 352, VAR1350: 1043, CLAMP_F: 120 }));
    expect(screen.getByText("1.515")).toBeTruthy();
    expect(within(fila("VAR1350")).getByText("1.043")).toBeTruthy();
    expect(screen.queryByText("1043")).toBeNull();
  });

  it("si llegan menos pide explicarlo y no deja pasar de lo despachado", async () => {
    await abrirRecepcion();
    fireEvent.change(screen.getByPlaceholderText(/Instalador u operario/), { target: { value: "Ing. Pérez" } });
    expect(botonRecibir().title).toBe("Escribe cuánto llegó de al menos un material.");
    llegoTodo("VAR1350");
    expect(botonRecibir().title).toBe("Sube la foto de la guía de remisión firmada.");
    subirGuia();
    expect(botonRecibir().disabled).toBe(false);

    llegaron("VAR1650", "351");
    expect(within(fila("VAR1650")).getByText(/No pueden llegar más de 350/)).toBeTruthy();
    expect(screen.getByLabelText("Recibidas VAR1650").getAttribute("aria-invalid")).toBe("true");
    expect(botonRecibir().disabled).toBe(true);

    llegaron("VAR1650", "342");
    expect(within(fila("VAR1650")).getByText("Falta despachar 2 · Falta recibir 8")).toBeTruthy();
    expect(within(fila("VAR1650")).getByText("Escribe qué pasó con las que no llegaron.")).toBeTruthy();
    expect(botonRecibir().disabled).toBe(true);

    fireEvent.change(screen.getByLabelText("Observación VAR1650"), { target: { value: "8 dobladas" } });
    expect(botonRecibir().disabled).toBe(false);
  });

  it("confirma una sola vez solo con cantidades y abre el seguimiento", async () => {
    vi.mocked(servicio.confirmarRecepcion).mockResolvedValue(VALIDACION({ estado: "despachada" }));
    await abrirRecepcion();
    fireEvent.change(screen.getByPlaceholderText(/Instalador u operario/), { target: { value: "Ing. Pérez" } });
    llegoTodo("VAR1350");
    llegaron("VAR1650", "342");
    fireEvent.change(screen.getByLabelText("Observación VAR1650"), { target: { value: "8 dobladas" } });
    const guia = subirGuia();

    await act(async () => {
      fireEvent.click(botonRecibir());
      fireEvent.click(botonRecibir());
    });

    expect(servicio.confirmarRecepcion).toHaveBeenCalledOnce();
    const [, datos, fotos, guiaEnviada] = vi.mocked(servicio.confirmarRecepcion).mock.calls[0];
    expect(datos).toEqual({
      numero: 1,
      recibido_por: "Ing. Pérez",
      observaciones: null,
      items: [
        { material_id: 10, cantidad_recibida: 342, observacion: "8 dobladas" },
        { material_id: 11, cantidad_recibida: 374, observacion: null },
        { material_id: 12, cantidad_recibida: null, observacion: null },
      ],
    });
    expect(fotos).toEqual([]);
    expect(guiaEnviada).toBe(guia);
    expect(await screen.findByText("SEGUIMIENTO")).toBeTruthy();
  });

  it("lo que faltaba se registra en la recepción 2, solo con lo que venía en camino", async () => {
    vi.mocked(servicio.confirmarRecepcion).mockResolvedValue(VALIDACION({ estado: "recibida" }));
    await abrirRecepcion(
      conDespachadas({ VAR1650: 352, VAR1350: 374, CLAMP_F: 120 }, { VAR1650: 344, VAR1350: 374 }),
      { recepciones: [RECEPCION] },
    );
    expect(estadoDe("VAR1350")).toBe("OK");
    expect(screen.queryByLabelText("Recibidas VAR1350")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText(/Instalador u operario/), { target: { value: "Ing. Pérez" } });
    llegoTodo("VAR1650", "CLAMP_F");
    expect(screen.getByText("0 de 3")).toBeTruthy();
    subirGuia();
    await act(async () => fireEvent.click(botonRecibir()));
    const [, datos] = vi.mocked(servicio.confirmarRecepcion).mock.calls[0];
    expect(datos.numero).toBe(2);
    expect(datos.items.map((i) => [i.material_id, i.cantidad_recibida])).toEqual([[10, 8], [12, 120]]);
  });

  it("si ya llegó todo lo que salió, dice qué falta despachar", async () => {
    vi.mocked(servicio.obtenerValidacion).mockResolvedValue(
      VALIDACION({
        estado: "despachada",
        materiales: conDespachadas({ VAR1650: 352, VAR1350: 374 }, { VAR1650: 352, VAR1350: 374 }),
        despachos: [DESPACHO],
        recepciones: [RECEPCION],
      }),
    );
    montar(<RecepcionPage />, "/validacion/recepcion/1", ["/validacion/recepcion/:cotizacionId"]);
    expect(await screen.findByText(/Ya se recibió todo lo que salió de planta\. Falta despachar: 120 CLAMP_F\./)).toBeTruthy();
    expect(screen.queryByText("Generar reporte de recepción")).toBeNull();
  });

  it("en el celular: el lote va antes que la lista, botones de 48 px y la acción principal fija abajo", async () => {
    await abrirRecepcion();
    const lista = screen.getByText("COTIZACIÓN DESPACHADA").closest("aside") as HTMLElement;
    expect(lista.className).toContain("order-2");
    for (const etiqueta of ["Recibidas VAR1650", "Llegó todo VAR1650"]) {
      expect(screen.getByLabelText(etiqueta).className).toContain("control-tactil");
    }
    const acciones = screen.getByTestId("acciones-recepcion");
    expect(acciones.className).toContain("sticky");
    const principal = within(acciones).getByText("Generar reporte de recepción");
    expect(principal.className).toContain("control-tactil");
    // Texto oscuro sobre el naranja también en modo claro (REGLAS-INTERFAZ.md)
    expect(principal.className).toContain("texto-sobre-solar");
    // Letra de 16 px en los campos: con menos, Safari del iPhone acerca la pantalla al escribir
    expect((screen.getByPlaceholderText("Instalador u operario que recibe en obra") as HTMLInputElement).className).toContain("text-base");
  });

  it("Limpiar vuelve todo el checklist a pendiente", async () => {
    await abrirRecepcion();
    llegoTodo("VAR1350");
    fireEvent.click(screen.getByText("Limpiar"));
    expect(screen.getByText("3 de 3")).toBeTruthy();
  });
});

// Seguimiento (RF-16)

async function abrirSeguimiento(v: Validacion) {
  vi.mocked(servicio.obtenerValidacion).mockResolvedValue(v);
  montar(<SeguimientoPage />, "/validacion/seguimiento/1", ["/validacion/seguimiento/:cotizacionId"]);
  await screen.findByText("ESTADO DE LA PROPUESTA");
}

describe("Reporte de recepción", () => {
  async function abrirRecibida() {
    vi.mocked(servicio.obtenerValidacion).mockResolvedValue(
      VALIDACION({ estado: "recibida", materiales: DESPACHADOS, despachos: [DESPACHO], recepciones: [RECEPCION], linea_tiempo: etapas(3) }),
    );
    montar(<RecepcionPage />, "/validacion/recepcion/1", ["/validacion/recepcion/:cotizacionId"]);
    await screen.findByText(/La recepción ya se registró/);
  }

  it("una recepción registrada se descarga en PDF con el nombre del backend", async () => {
    vi.mocked(servicio.obtenerReporteRecepcion).mockResolvedValue(new Blob(["%PDF"]));
    const originales = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:reporte"), revokeObjectURL: vi.fn() });
    const clic = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("Recepción CT-024-2026.pdf");
      expect(this.href).toBe("blob:reporte");
    });
    try {
      await abrirRecibida();
      await act(async () => fireEvent.click(screen.getByText("Descargar reporte (PDF)")));
      expect(servicio.obtenerReporteRecepcion).toHaveBeenCalledWith(1);
      expect(clic).toHaveBeenCalledOnce();
    } finally {
      Object.assign(URL, originales);
    }
  });

  // El 409 real llega como Blob: lo convierte el interceptor de api.ts (api.test.tsx)
  it("si falla la descarga lo dice ahí mismo", async () => {
    vi.mocked(servicio.obtenerReporteRecepcion).mockRejectedValue(
      new AxiosError("409", "ERR", undefined, undefined, {
        status: 409,
        data: { detail: "Todavía no se registra la recepción de esta propuesta." },
        statusText: "",
        headers: {},
        config: { headers: new AxiosHeaders() },
      }),
    );
    await abrirRecibida();
    await act(async () => fireEvent.click(screen.getByText("Descargar reporte (PDF)")));
    expect(screen.getByRole("alert").textContent).toContain("Todavía no se registra la recepción");
  });

  it("la fecha de la recepción no deja dos puntos al final (a. m..)", async () => {
    await abrirRecibida();
    expect(screen.getByText(/La recepción ya se registró/).textContent).not.toMatch(/\.\.$/);
  });

  it("un lote que todavía no se recibe no ofrece el reporte", async () => {
    await abrirRecepcion();
    expect(screen.queryByText("Descargar reporte (PDF)")).toBeNull();
  });
});

describe("Seguimiento de la propuesta", () => {
  it("muestra la línea de tiempo y los reportes de despacho y recepción", async () => {
    await abrirSeguimiento(
      VALIDACION({ estado: "recibida", materiales: DESPACHADOS, despachos: [DESPACHO], recepciones: [RECEPCION], linea_tiempo: etapas(3) }),
    );
    const linea = screen.getByRole("list", { name: "Estado de la propuesta" });
    expect(within(linea).getByText("Ing. Pérez")).toBeTruthy();
    expect(within(linea).getByText("siguiente")).toBeTruthy();

    expect(screen.getByText("Reporte de despacho")).toBeTruthy();
    expect(screen.getByText("Dos varillas con fallas")).toBeTruthy();
    expect(screen.getByText("Reporte de recepción")).toBeTruthy();
    expect(screen.getByText("8 dobladas")).toBeTruthy();
    expect(screen.getByText(/2 de 3 materiales revisados · 1 con diferencia · 1 pendiente$/)).toBeTruthy();
    await waitFor(() => expect(servicio.obtenerFoto).toHaveBeenCalledWith(1, 5));
  });

  it("avisa lo que falta por enviar y muestra cada despacho con lo que ya había salido", async () => {
    const segundo = {
      ...DESPACHO,
      numero: 2,
      justificacion: null,
      fotos: [],
      items: [{ ...DESPACHO.items[1], cantidad_previa: 300, cantidad_despachada: 54, diferencia: -20 }],
    };
    await abrirSeguimiento(
      VALIDACION({
        estado: "despachada",
        materiales: conDespachadas({ VAR1650: 352, VAR1350: 354 }),
        despachos: [DESPACHO, segundo],
        linea_tiempo: etapas(2),
      }),
    );
    const aviso = screen.getByText("Falta material por enviar").parentElement as HTMLElement;
    expect(aviso.textContent).toContain("20 VAR1350, 120 CLAMP_F.");
    expect(within(aviso).getByText("Registrar otro despacho").getAttribute("href")).toBe("/validacion/despacho/1");
    expect(screen.getByText("Reporte de despacho 1")).toBeTruthy();
    const reporte = screen.getByText("Reporte de despacho 2").closest("section") as HTMLElement;
    expect(within(reporte).getByText("Ya enviada")).toBeTruthy();
    expect(within(reporte).getByText("300")).toBeTruthy();
  });

  it("con una recepción incompleta muestra su reporte y ofrece registrar la otra", async () => {
    await abrirSeguimiento(
      VALIDACION({
        estado: "despachada",
        materiales: conDespachadas({ VAR1650: 352, VAR1350: 374, CLAMP_F: 120 }, { VAR1650: 344, VAR1350: 374 }),
        despachos: [DESPACHO],
        recepciones: [RECEPCION],
        linea_tiempo: etapas(2),
      }),
    );
    expect(screen.getByText("Reporte de recepción")).toBeTruthy();
    expect(screen.queryByText("Falta material por enviar")).toBeNull();
    expect(screen.getByText("Registrar otra recepción").getAttribute("href")).toBe("/validacion/recepcion/1");
  });

  it("las cantidades de los reportes llevan punto de miles (corrida 3 de la E2E)", async () => {
    const grande = { ...DESPACHO.items[1], cantidad_cotizada: 1044, cantidad_despachada: 1043, diferencia: -1 };
    const recibida = { ...RECEPCION.items[0], cantidad_esperada: 1043, cantidad_recibida: 1040, diferencia: -3 };
    await abrirSeguimiento(
      VALIDACION({
        estado: "recibida",
        despachos: [{ ...DESPACHO, items: [grande] }],
        recepciones: [{ ...RECEPCION, items: [recibida] }],
        linea_tiempo: etapas(3),
      }),
    );
    const filaDespacho = screen.getAllByRole("row").find((f) => f.textContent?.includes("1.044"));
    expect(filaDespacho?.textContent).toContain("1.043");
    expect(screen.getAllByText("1.043").length).toBe(2);
    expect(screen.getByText("1.040")).toBeTruthy();
    expect(screen.queryByText("1044")).toBeNull();
  });

  it("marca la propuesta recibida como instalada tras confirmar", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(servicio.marcarInstalada).mockResolvedValue(
      VALIDACION({ estado: "instalada", materiales: DESPACHADOS, despachos: [DESPACHO], recepciones: [RECEPCION], linea_tiempo: etapas(4) }),
    );
    await abrirSeguimiento(
      VALIDACION({ estado: "recibida", materiales: DESPACHADOS, despachos: [DESPACHO], recepciones: [RECEPCION], linea_tiempo: etapas(3) }),
    );

    await act(async () => {
      fireEvent.click(screen.getByText("Marcar como instalada"));
      fireEvent.click(screen.getByText(/Marcar como instalada|Registrando/));
    });

    expect(servicio.marcarInstalada).toHaveBeenCalledOnce();
    expect(await screen.findAllByText("Instalada")).toBeTruthy();
    expect(screen.queryByText("Marcar como instalada")).toBeNull();
  });

  it("sin el permiso no ofrece marcarla como instalada", async () => {
    permisos.lista = ["despacho"];
    await abrirSeguimiento(
      VALIDACION({ estado: "recibida", materiales: DESPACHADOS, despachos: [DESPACHO], recepciones: [RECEPCION], linea_tiempo: etapas(3) }),
    );
    expect(screen.queryByText("Marcar como instalada")).toBeNull();
  });

  it("sin despacho ofrece registrarlo a quien puede despachar", async () => {
    await abrirSeguimiento(VALIDACION());
    expect(screen.getByText("Registrar el despacho").closest("a")?.getAttribute("href")).toBe("/validacion/despacho/1");
  });
});
