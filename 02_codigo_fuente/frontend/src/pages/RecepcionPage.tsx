/**
 * Recepción en terreno (RF-15).
 *
 * Como en el prototipo (Pantalla 8): se elige la cotización despachada y
 * se revisa material por material, con lo cotizado, lo despachado y lo
 * recibido. Quien recibe solo escribe cuánto llegó: el sistema pone OK
 * cuando ya llegó todo lo cotizado y Pendiente si falta despacharlo o
 * recibirlo (Santiago, 30/12).
 *
 * "Generar reporte de recepción" confirma lo que llegó y abre el reporte.
 * La propuesta pasa a recibida (RF-16) cuando todo está en OK; mientras
 * tanto, lo que falta se registra aquí mismo en otra recepción. Una
 * recepción confirmada no se modifica.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { EstadoCotizacionBadge } from "@/components/EstadoCotizacionBadge";
import { ListaCotizacionesValidacion } from "@/components/ListaCotizacionesValidacion";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useCambiosSinGuardar } from "@/hooks/useCambiosSinGuardar";
import { mensajeDeError } from "@/services/api";
import {
  confirmarRecepcion,
  EXTENSIONES_FOTO,
  listarPorRecibir,
  MAXIMO_FOTOS,
  nombreReporteRecepcion,
  obtenerReporteRecepcion,
  obtenerValidacion,
  problemaDeLaFoto,
} from "@/services/validacion";
import { ETIQUETAS_ESTADO_ITEM, EstadoCotizacion, type EstadoItemRecepcion, type MaterialAValidar, type Validacion } from "@/types/api";
import { formatoCantidad } from "@/utils/dinero";
import { guardarArchivo } from "@/utils/descargas";
import { cerrarFrase, fechaHora } from "@/utils/fechas";

// En el celular, controles de 48 px y letra de 16 px: con menos, Safari del iPhone acerca la pantalla al escribir
const CAMPO =
  "w-full min-h-12 rounded-md border border-acero-300 bg-acero-50 px-3 py-2 text-base text-acero-900 placeholder:text-acero-400 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500 sm:min-h-0 sm:text-sm";
const BOTON_SECUNDARIO =
  "min-h-12 rounded-md border border-acero-300 px-4 py-2 text-sm text-acero-700 hover:bg-acero-100 disabled:opacity-50 sm:min-h-0";
const ETIQUETA = "block text-xs font-medium text-acero-600";
const TARJETA = "rounded-md border border-acero-200 bg-superficie p-4";
const TITULO_TARJETA = "text-xs font-semibold tracking-wider text-acero-400";

const ESTILO_ESTADO: Record<EstadoItemRecepcion, string> = {
  ok: "border-green-300 bg-green-50",
  diferencia: "border-amber-300 bg-amber-50",
  pendiente: "border-acero-200 bg-superficie",
};
const BADGE_ESTADO: Record<EstadoItemRecepcion, string> = {
  ok: "bg-green-100 text-green-800",
  diferencia: "bg-amber-100 text-amber-900",
  pendiente: "bg-sky-100 text-sky-800",
};

interface FilaChecklist {
  recibida: string;
  observacion: string;
}

const FILA_VACIA: FilaChecklist = { recibida: "", observacion: "" };

const esCantidad = (texto: string) => /^\d+$/.test(texto.trim());

export function RecepcionPage() {
  const { cotizacionId: parametro } = useParams();
  const id = parametro ? Number(parametro) : null;
  const cotizacionId = id !== null && Number.isInteger(id) && id > 0 ? id : null;

  return (
    <div className="w-full">
      <nav className="text-sm text-acero-500">
        <span>Operaciones</span>
        <span className="mx-2">/</span>
        <span>Validación de materiales</span>
        <span className="mx-2">/</span>
        <span className="text-acero-700">Recepción en terreno</span>
      </nav>
      <h1 className="mt-3 text-2xl font-bold text-acero-900">Recepción en terreno</h1>
      <p className="mt-1 text-sm text-acero-500">Verificación de los materiales recibidos frente a los cotizados y despachados.</p>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {/* En el celular, con un lote elegido, el checklist va primero y la lista queda debajo */}
        <aside className={cotizacionId === null ? "" : "order-2 lg:order-none"}>
          <ListaCotizacionesValidacion
            titulo="COTIZACIÓN DESPACHADA"
            cargar={listarPorRecibir}
            rutaDe={(c) => `/validacion/recepcion/${c}`}
            seleccionada={cotizacionId}
            vacio="No hay lotes despachados por recibir."
          />
        </aside>
        <section className={`space-y-4 lg:col-span-2 ${cotizacionId === null ? "" : "order-1 lg:order-none"}`}>
          {cotizacionId === null ? (
            <div className={`${TARJETA} text-sm text-acero-500`}>Selecciona el lote que llegó a obra.</div>
          ) : (
            // La clave reinicia el checklist al cambiar de cotización
            <ChecklistRecepcion key={cotizacionId} cotizacionId={cotizacionId} />
          )}
        </section>
      </div>
    </div>
  );
}

/** El checklist de un lote despachado, con los datos de quien recibe. */
function ChecklistRecepcion({ cotizacionId }: { cotizacionId: number }) {
  const navegar = useNavigate();
  const unaVez = useAccionUnica();

  const [validacion, setValidacion] = useState<Validacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [filas, setFilas] = useState<Record<number, FilaChecklist>>({});
  const [recibidoPor, setRecibidoPor] = useState("");
  const [observaciones, setObservaciones] = useState("");
  const [fotos, setFotos] = useState<File[]>([]);
  const [guia, setGuia] = useState<File | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entrada = useRef<HTMLInputElement>(null);
  const entradaGuia = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelado = false;
    obtenerValidacion(cotizacionId)
      .then((v) => {
        if (cancelado) return;
        setValidacion(v);
      })
      .catch((e) => {
        if (!cancelado) setErrorCarga(mensajeDeError(e, "No se pudo cargar la cotización"));
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [cotizacionId]);

  /** Todo lo cotizado menos la logística */
  const items = useMemo(() => (validacion?.materiales ?? []).filter((m) => m.se_recibe), [validacion]);
  /** Lo que salió de planta y todavía no se recibe: es lo que se registra ahora */
  const enCamino = items.filter((m) => m.por_recibir > 0);
  const faltaDespachar = items.filter((m) => m.falta_despachar > 0);
  const recepciones = validacion?.recepciones ?? [];
  const ultimaRecepcion = recepciones.at(-1);
  const ultimoDespacho = validacion?.despachos.at(-1);
  const porRecibir =
    !validacion?.cancelada_at && validacion?.estado === EstadoCotizacion.DESPACHADA && enCamino.length > 0;

  const filaDe = (m: MaterialAValidar) => filas[m.material_id] ?? FILA_VACIA;
  const cantidadValida = (m: MaterialAValidar) =>
    esCantidad(filaDe(m).recibida) && Number(filaDe(m).recibida) <= m.por_recibir;
  const llegaron = (m: MaterialAValidar) => (cantidadValida(m) ? Number(filaDe(m).recibida) : 0);
  const llegoMenos = (m: MaterialAValidar) => cantidadValida(m) && llegaron(m) < m.por_recibir;
  /** Lo decide el sistema, no quien recibe: OK si ya llegó todo lo cotizado (Santiago, 30/12) */
  const estadoDe = (m: MaterialAValidar): EstadoItemRecepcion =>
    m.falta_despachar === 0 && llegaron(m) === m.por_recibir ? "ok" : "pendiente";

  function problemaDeFila(m: MaterialAValidar): string | null {
    const fila = filaDe(m);
    if (!fila.recibida.trim()) return null;
    if (!esCantidad(fila.recibida)) return "Escribe un número entero, sin puntos ni letras.";
    if (!cantidadValida(m)) return `No pueden llegar más de ${formatoCantidad(m.por_recibir)}, que es lo que salió de planta.`;
    if (llegoMenos(m) && !fila.observacion.trim()) return "Escribe qué pasó con las que no llegaron.";
    return null;
  }

  const totales = {
    cotizadas: items.reduce((s, m) => s + m.cantidad, 0),
    despachadas: items.reduce((s, m) => s + m.despachada, 0),
    recibidas: items.reduce((s, m) => s + m.recibida + llegaron(m), 0),
    pendientes: items.filter((m) => estadoDe(m) === "pendiente").length,
  };
  const filasConProblema = enCamino.filter((m) => problemaDeFila(m) !== null);
  const hayCambios =
    porRecibir &&
    !enviando &&
    (Object.values(filas).some((f) => f.recibida.trim() !== "" || f.observacion.trim() !== "") ||
      recibidoPor.trim() !== "" ||
      observaciones.trim() !== "" ||
      fotos.length > 0 ||
      guia !== null);
  const permitirSalida = useCambiosSinGuardar(hayCambios);

  const impedimento = !validacion
    ? "Selecciona una cotización."
    : filasConProblema.length > 0
      ? `Revisa estos materiales: ${filasConProblema.map((m) => m.codigo).join(", ")}.`
      : enCamino.every((m) => llegaron(m) === 0)
        ? "Escribe cuánto llegó de al menos un material."
        : !recibidoPor.trim()
          ? "Indica quién recibió el lote."
          : !guia
            ? "Sube la foto de la guía de remisión firmada."
            : null;

  function cambiarFila(materialId: number, cambios: Partial<FilaChecklist>) {
    setFilas((actuales) => ({ ...actuales, [materialId]: { ...FILA_VACIA, ...actuales[materialId], ...cambios } }));
  }

  function agregarFoto(lista: FileList | null) {
    const archivo = lista?.[0];
    if (!archivo) return;
    const problema = problemaDeLaFoto(archivo);
    if (problema) {
      setError(problema);
      return;
    }
    if (fotos.length >= MAXIMO_FOTOS) {
      setError(`Se admiten hasta ${MAXIMO_FOTOS} fotos por recepción.`);
      return;
    }
    setError(null);
    setFotos((f) => [...f, archivo]);
  }

  function elegirGuia(lista: FileList | null) {
    const archivo = lista?.[0];
    if (!archivo) return;
    const problema = problemaDeLaFoto(archivo);
    if (problema) {
      setError(problema);
      return;
    }
    setError(null);
    setGuia(archivo);
  }

  function limpiar() {
    if (!validacion) return;
    setFilas({});
    setObservaciones("");
    setFotos([]);
    setGuia(null);
    setError(null);
  }

  // Reporte de recepción en PDF (#194), para guardarlo o enviarlo desde el celular
  const [descargando, setDescargando] = useState(false);
  const [errorReporte, setErrorReporte] = useState<string | null>(null);

  async function descargarReporte() {
    if (!validacion) return;
    setErrorReporte(null);
    setDescargando(true);
    try {
      guardarArchivo(await obtenerReporteRecepcion(validacion.cotizacion_id), nombreReporteRecepcion(validacion));
    } catch (e) {
      setErrorReporte(mensajeDeError(e, "No se pudo descargar el reporte"));
    } finally {
      setDescargando(false);
    }
  }

  async function confirmar() {
    if (!validacion || impedimento || !guia) return;
    setError(null);
    setEnviando(true);
    try {
      await confirmarRecepcion(
        validacion.cotizacion_id,
        {
          numero: recepciones.length + 1,
          recibido_por: recibidoPor.trim(),
          observaciones: observaciones.trim() || null,
          items: enCamino.map((m) => ({
            material_id: m.material_id,
            cantidad_recibida: filaDe(m).recibida.trim() ? llegaron(m) : null,
            observacion: filaDe(m).observacion.trim() || null,
          })),
        },
        fotos,
        guia,
      );
      permitirSalida();
      void navegar(`/validacion/seguimiento/${validacion.cotizacion_id}`);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo registrar la recepción"));
      setEnviando(false);
    }
  }

  if (cargando) return <p className="text-sm text-acero-500">Cargando cotización…</p>;
  if (errorCarga || !validacion) {
    return (
      <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {errorCarga ?? "No se encontró la cotización."}
      </p>
    );
  }

  return (
    <>
      <div className={`${TARJETA} flex flex-wrap items-start justify-between gap-3`}>
        <div>
          <p className="font-mono text-sm text-solar-700">{validacion.numero_proforma}</p>
          <p className="text-lg font-semibold text-acero-900">{validacion.cliente_nombre}</p>
          {ultimoDespacho && (
            <p className="text-sm text-acero-500">
              Despachado {fechaHora(ultimoDespacho.created_at)} a {ultimoDespacho.destino}
            </p>
          )}
        </div>
        <div className="text-right">
          <p className="text-xs text-acero-500">Estado actual</p>
          <EstadoCotizacionBadge estado={validacion.estado} cancelada={Boolean(validacion.cancelada_at)} />
        </div>
      </div>

      {!porRecibir ? (
        <div className={TARJETA}>
          <p className="text-sm text-acero-700">
            {validacion.cancelada_at && !ultimaRecepcion
              ? "Esta propuesta está cancelada: el lote no se recibe."
              : validacion.estado === EstadoCotizacion.COTIZADA
                ? "Este lote todavía no se despacha."
                : validacion.estado === EstadoCotizacion.DESPACHADA && !validacion.cancelada_at
                  ? `Ya se recibió todo lo que salió de planta. Falta despachar: ${faltaDespachar
                      .map((m) => `${formatoCantidad(m.falta_despachar)} ${m.codigo}`)
                      .join(", ")}.`
                  : cerrarFrase(`La recepción ya se registró${ultimaRecepcion ? ` el ${fechaHora(ultimaRecepcion.created_at)}` : ""}`)}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            {ultimaRecepcion && (
              <button
                type="button"
                onClick={() => void unaVez("reporte", descargarReporte)}
                disabled={descargando}
                className="control-tactil w-full rounded-md bg-solar-500 px-4 py-2 text-sm font-semibold texto-sobre-solar hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {descargando ? "Descargando…" : "Descargar reporte (PDF)"}
              </button>
            )}
            <Link
              to={`/validacion/seguimiento/${validacion.cotizacion_id}`}
              className="text-sm font-semibold text-solar-700 hover:underline"
            >
              Ver el seguimiento de la propuesta
            </Link>
          </div>
          {errorReporte && (
            <p role="alert" className="mt-2 text-sm text-red-700">
              {errorReporte}
            </p>
          )}
        </div>
      ) : (
        <>
          {error && (
            <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {error}
            </div>
          )}

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            {[
              { titulo: "Cotizadas", valor: formatoCantidad(totales.cotizadas), color: "text-acero-700" },
              { titulo: "Despachadas", valor: formatoCantidad(totales.despachadas), color: "text-sky-800" },
              { titulo: "Recibidas", valor: formatoCantidad(totales.recibidas), color: "text-green-700" },
              { titulo: "Materiales pendientes", valor: `${totales.pendientes} de ${items.length}`, color: "text-amber-700" },
            ].map((c) => (
              <div key={c.titulo} className="rounded-md border border-acero-200 bg-superficie px-1 py-2 text-center sm:p-3">
                <dd className={`text-lg font-bold tabular-nums sm:text-2xl ${c.color}`}>{c.valor}</dd>
                <dt className="text-xs text-acero-500">{c.titulo}</dt>
              </div>
            ))}
          </dl>

          <div>
            <h2 className="text-sm font-semibold text-acero-900">Checklist de materiales</h2>
            <p className="mt-1 text-xs text-acero-500">
              Escribe cuánto llegó de cada material. El sistema lo pone en OK cuando ya llegó todo lo cotizado.
            </p>
            <ul className="mt-3 space-y-3">
              {items.map((m) => {
                const fila = filaDe(m);
                const estado = estadoDe(m);
                const problema = problemaDeFila(m);
                const faltaPorLlegar = m.por_recibir - llegaron(m);
                return (
                  <li
                    key={m.material_id}
                    data-testid={`fila-${m.codigo}`}
                    className={`rounded-md border p-3 sm:p-4 ${ESTILO_ESTADO[estado]}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-acero-900">
                        {m.codigo} <span className="font-normal text-acero-600">· {m.nombre}</span>
                      </p>
                      <span
                        data-testid={`estado-${m.codigo}`}
                        className={`rounded-sm px-1.5 py-px text-xs font-medium ${BADGE_ESTADO[estado]}`}
                      >
                        {ETIQUETAS_ESTADO_ITEM[estado]}
                      </span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-end gap-x-6 gap-y-3 text-sm">
                      <dl className="flex gap-x-6 text-right tabular-nums">
                        {[
                          ["Cotizadas", m.cantidad],
                          ["Despachadas", m.despachada],
                          ...(m.por_recibir === 0 || m.recibida > 0 ? [["Ya recibidas", m.recibida] as const] : []),
                        ].map(([titulo, cantidad]) => (
                          <div key={titulo}>
                            <dt className="text-xs text-acero-500">{titulo}</dt>
                            <dd className="font-semibold text-acero-800">{formatoCantidad(Number(cantidad))}</dd>
                          </div>
                        ))}
                      </dl>
                      {m.por_recibir > 0 && (
                        <div className="flex w-full items-end gap-2 sm:ml-auto sm:w-auto">
                          <label className={`${ETIQUETA} flex-1 sm:flex-none`}>
                            Recibidas
                            <input
                              aria-label={`Recibidas ${m.codigo}`}
                              inputMode="numeric"
                              aria-invalid={fila.recibida.trim() && !cantidadValida(m) ? true : undefined}
                              aria-describedby={problema ? `problema-${m.codigo}` : undefined}
                              value={fila.recibida}
                              onChange={(e) => cambiarFila(m.material_id, { recibida: e.target.value })}
                              className="control-tactil texto-control mt-1 block w-full rounded-md border border-acero-400 bg-acero-50 px-2 py-1 text-right tabular-nums text-acero-900 sm:w-28 claro:border-acero-500"
                            />
                          </label>
                          <button
                            type="button"
                            aria-label={`Llegó todo ${m.codigo}`}
                            onClick={() => cambiarFila(m.material_id, { recibida: String(m.por_recibir), observacion: "" })}
                            className="control-tactil w-40 whitespace-nowrap rounded-md border border-acero-400 px-3 text-sm text-acero-700 hover:bg-acero-100 claro:border-acero-500"
                          >
                            Llegó todo ({formatoCantidad(m.por_recibir)})
                          </button>
                        </div>
                      )}
                    </div>
                    {estado === "pendiente" && (
                      <p className="mt-2 text-xs font-medium text-amber-800">
                        {[
                          m.falta_despachar > 0 && `Falta despachar ${formatoCantidad(m.falta_despachar)}`,
                          faltaPorLlegar > 0 && `Falta recibir ${formatoCantidad(faltaPorLlegar)}`,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    )}
                    {(llegoMenos(m) || fila.observacion !== "") && (
                      <label className={`mt-3 ${ETIQUETA}`}>
                        Observación {llegoMenos(m) && "*"}
                        <input
                          aria-label={`Observación ${m.codigo}`}
                          className={`mt-1 ${CAMPO}`}
                          value={fila.observacion}
                          maxLength={500}
                          placeholder="Qué pasó con las que no llegaron"
                          onChange={(e) => cambiarFila(m.material_id, { observacion: e.target.value })}
                        />
                      </label>
                    )}
                    {problema && (
                      <p id={`problema-${m.codigo}`} className="mt-2 text-xs text-amber-800">
                        {problema}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className={TARJETA}>
            <h2 className={TITULO_TARJETA}>DATOS DE LA RECEPCIÓN</h2>
            <div className="mt-3 space-y-3">
              <label className={ETIQUETA}>
                Recibido por *
                <input
                  className={`mt-1 ${CAMPO}`}
                  value={recibidoPor}
                  maxLength={120}
                  placeholder="Instalador u operario que recibe en obra"
                  onChange={(e) => setRecibidoPor(e.target.value)}
                />
              </label>
              <label className={ETIQUETA}>
                Observaciones generales
                <textarea
                  className={`mt-1 ${CAMPO}`}
                  rows={3}
                  maxLength={2000}
                  value={observaciones}
                  placeholder="Acuerdos con el cliente, reposiciones, estado del transporte"
                  onChange={(e) => setObservaciones(e.target.value)}
                />
              </label>
              <div>
                <p className={ETIQUETA}>Guía de remisión firmada</p>
                <input
                  ref={entradaGuia}
                  type="file"
                  className="hidden"
                  data-testid="foto-guia"
                  accept={EXTENSIONES_FOTO.join(",")}
                  onChange={(e) => {
                    elegirGuia(e.target.files);
                    e.target.value = "";
                  }}
                />
                <div className="mt-1 flex flex-wrap items-center gap-3 text-sm text-acero-700">
                  <button type="button" onClick={() => entradaGuia.current?.click()} className={`w-full sm:w-auto ${BOTON_SECUNDARIO}`}>
                    {guia ? "Cambiar foto de la guía" : "Subir foto de la guía"}
                  </button>
                  {guia && <span>{guia.name}</span>}
                </div>
              </div>
              <div>
                <input
                  ref={entrada}
                  type="file"
                  className="hidden"
                  data-testid="foto-recepcion"
                  accept={EXTENSIONES_FOTO.join(",")}
                  onChange={(e) => {
                    agregarFoto(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => entrada.current?.click()}
                  disabled={fotos.length >= MAXIMO_FOTOS}
                  className={`w-full sm:w-auto ${BOTON_SECUNDARIO}`}
                >
                  Subir foto de evidencia
                </button>
                {fotos.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm text-acero-700">
                    {fotos.map((f, indice) => (
                      <li key={`${f.name}-${indice}`} className="flex items-center justify-between gap-3 sm:justify-start">
                        <span className="min-w-0 truncate">{f.name}</span>
                        <button
                          type="button"
                          onClick={() => setFotos((actuales) => actuales.filter((_, j) => j !== indice))}
                          className="min-h-12 px-2 text-sm text-red-700 hover:underline sm:min-h-0 sm:px-0 sm:text-xs"
                        >
                          Quitar
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>

          {/* En el celular queda fija abajo, al alcance del pulgar */}
          <div
            data-testid="acciones-recepcion"
            className="sticky -bottom-4 z-10 -mx-3 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t border-acero-200 bg-superficie px-3 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0"
          >
            {impedimento && <p className="w-full text-xs text-acero-500 sm:w-auto">{impedimento}</p>}
            <button type="button" onClick={limpiar} disabled={enviando} className={BOTON_SECUNDARIO}>
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => void unaVez("recibir", confirmar)}
              disabled={impedimento !== null || enviando}
              title={impedimento ?? undefined}
              className="control-tactil flex-1 rounded-md bg-solar-500 px-5 py-2.5 text-sm font-semibold texto-sobre-solar transition hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50 sm:flex-none"
            >
              {enviando ? "Registrando…" : "Generar reporte de recepción"}
            </button>
          </div>
          {totales.pendientes > 0 && !impedimento && (
            <p className="text-right text-xs text-acero-500">
              {totales.pendientes === 1 ? "Queda 1 material pendiente" : `Quedan ${totales.pendientes} materiales pendientes`}:
              la propuesta se cierra cuando llegue todo.
            </p>
          )}
        </>
      )}
    </>
  );
}
