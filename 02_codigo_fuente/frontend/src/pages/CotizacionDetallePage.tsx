/**
 * Detalle de una cotización (RF-10).
 *
 * Todo lo que quedó persistido al emitirla: snapshot del cliente,
 * ítems (L, A, B), desglose de materiales y totales. No se recalcula
 * contra el catálogo actual (ver CotizacionDetalleLeer en el backend).
 *
 * Arriba, la línea de tiempo de la propuesta (RF-16) con el enlace a los
 * reportes de despacho y recepción. Después de los ítems, la planta del
 * proyecto (pedido de Santi, 17 de noviembre).
 *
 * Mientras no se haya enviado al cliente, "Editar cotización" (junto a
 * los materiales) corrige las condiciones, las cantidades y los precios
 * unitarios (pedido de Joseph del 7 de diciembre).
 *
 * La proforma se descarga en PDF (la que se envía) o en Excel (para
 * editarla), y se envía por correo o WhatsApp desde el sistema (ver
 * EnvioProforma). Al primer envío ya no se puede corregir ni eliminar: solo cancelar, y
 * la proforma queda en el historial.
 */

import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { DialogoConfirmar } from "@/components/DialogoConfirmar";
import { EdicionCotizacion } from "@/components/EdicionCotizacion";
import { EnvioProforma } from "@/components/EnvioProforma";
import { EstadoCotizacionBadge } from "@/components/EstadoCotizacionBadge";
import { LineaTiempoPropuesta } from "@/components/LineaTiempoPropuesta";
import { PlantaCotizacion } from "@/components/PlantaCotizacion";
import { mensajeDeError } from "@/services/api";
import { cancelarCotizacion, obtenerCotizacion, obtenerProformaExcel, obtenerProformaPdf } from "@/services/cotizaciones";
import { eliminarProyecto } from "@/services/proyectos";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAuth } from "@/hooks/useAuth";
import { obtenerValidacion } from "@/services/validacion";
import { CondicionesCotizacion } from "@/components/CondicionesCotizacion";
import { EstadoCotizacion, Permiso, type CotizacionDetalle, type EventoEstado } from "@/types/api";
import { formatoCantidad, formatoMoneda } from "@/utils/dinero";
import { cerrarFrase, fechaHora } from "@/utils/fechas";
import { guardarArchivo } from "@/utils/descargas";
import { nombreArchivoProforma } from "@/utils/proforma";

const formatoPorcentaje = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 2 });

const BOTON_DESCARGA =
  "rounded-md border border-acero-300 px-4 py-2 text-center text-sm text-acero-700 hover:bg-acero-100 disabled:cursor-not-allowed disabled:opacity-50";
/** Ruta por la que se llegó al detalle (con los filtros del historial activos) */
interface EstadoNavegacion {
  volverA?: string;
}

export function CotizacionDetallePage() {
  const { cotizacionId } = useParams();
  const location = useLocation();
  const volverA = (location.state as EstadoNavegacion | null)?.volverA ?? "/consultas/cotizaciones";
  const navegar = useNavigate();
  // Vuelve a la pantalla de antes (la confirmación del proyecto, el historial...); si se abrió directo, al historial
  const volver = () => void (location.key !== "default" ? navegar(-1) : navegar(volverA));
  const [cotizacion, setCotizacion] = useState<CotizacionDetalle | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [descargando, setDescargando] = useState<"ver" | "pdf" | "xlsx" | null>(null);
  const [errorDescarga, setErrorDescarga] = useState<string | null>(null);
  const [lineaTiempo, setLineaTiempo] = useState<EventoEstado[] | null>(null);
  const { tienePermiso } = useAuth();
  const [editando, setEditando] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(false);
  const [eliminando, setEliminando] = useState(false);
  const [confirmandoCancelar, setConfirmandoCancelar] = useState(false);
  const [cancelandoProyecto, setCancelandoProyecto] = useState(false);
  const unaVez = useAccionUnica();
  const [avisoEdicion, setAvisoEdicion] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const enviada = Boolean(cotizacion?.enviada_at);
  const cancelada = Boolean(cotizacion?.cancelada_at);
  const puedeCancelar =
    cotizacion !== null &&
    !cancelada &&
    cotizacion.estado !== EstadoCotizacion.INSTALADA &&
    (tienePermiso(Permiso.GENERAR_LAYOUT) || tienePermiso(Permiso.CARGAR_BOCETO));
  const puedeEditar = puedeCancelar && !enviada && cotizacion.estado === EstadoCotizacion.COTIZADA;

  async function eliminar(proyectoId: number) {
    setConfirmandoEliminar(false);
    setAvisoEdicion(null);
    setEliminando(true);
    try {
      await eliminarProyecto(proyectoId);
      navegar(volverA, { replace: true });
    } catch (e) {
      setAvisoEdicion({ tipo: "error", texto: mensajeDeError(e, "No se pudo eliminar el proyecto") });
      setEliminando(false);
    }
  }

  async function cancelarProyecto(id: number) {
    setConfirmandoCancelar(false);
    setAvisoEdicion(null);
    setCancelandoProyecto(true);
    try {
      setCotizacion(await cancelarCotizacion(id));
    } catch (e) {
      setAvisoEdicion({ tipo: "error", texto: mensajeDeError(e, "No se pudo cancelar el proyecto") });
    } finally {
      setCancelandoProyecto(false);
    }
  }

  async function descargarProforma(extension: "pdf" | "xlsx") {
    if (!cotizacion) return;
    setDescargando(extension);
    setErrorDescarga(null);
    try {
      const blob = extension === "pdf" ? await obtenerProformaPdf(cotizacion.id) : await obtenerProformaExcel(cotizacion.id);
      guardarArchivo(blob, nombreArchivoProforma(cotizacion, extension));
    } catch (e) {
      setErrorDescarga(mensajeDeError(e, "No se pudo descargar la proforma"));
    } finally {
      setDescargando(null);
    }
  }

  /**
   * La proforma tal como se envía, en otra pestaña, sin descargarla
   * (revisión del 16 de diciembre). La pestaña se abre en el mismo clic, si
   * no el navegador la bloquea, y se cierra si la descarga falla.
   */
  async function verProforma() {
    if (!cotizacion) return;
    setDescargando("ver");
    setErrorDescarga(null);
    const ventana = window.open("", "_blank");
    try {
      const url = URL.createObjectURL(await obtenerProformaPdf(cotizacion.id));
      if (ventana) ventana.location.href = url;
      else window.open(url, "_blank");
      // La pestaña ya la cargó; se libera después para no cortarla
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (e) {
      ventana?.close();
      setErrorDescarga(mensajeDeError(e, "No se pudo abrir la proforma"));
    } finally {
      setDescargando(null);
    }
  }

  // La línea de tiempo es complementaria: si no carga, el detalle se muestra igual
  useEffect(() => {
    let cancelado = false;
    obtenerValidacion(Number(cotizacionId))
      .then((v) => {
        if (!cancelado) setLineaTiempo(v.linea_tiempo);
      })
      .catch(() => {
        if (!cancelado) setLineaTiempo(null);
      });
    return () => {
      cancelado = true;
    };
  }, [cotizacionId]);

  useEffect(() => {
    let cancelado = false;
    obtenerCotizacion(Number(cotizacionId))
      .then((datos) => {
        if (!cancelado) setCotizacion(datos);
      })
      .catch((e) => {
        if (!cancelado) setError(mensajeDeError(e, "No se pudo cargar la cotización"));
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [cotizacionId]);

  return (
    <div className="w-full">
      <nav className="text-xs text-acero-500">
        <button type="button" onClick={volver} className="hover:text-solar-700 hover:underline">
          ← Volver
        </button>
        <span className="mx-2">·</span>
        <Link to={volverA} className="hover:text-solar-700 hover:underline">
          Cotizaciones
        </Link>
        <span className="mx-2">/</span>
        <span className="text-acero-700">Cotización {cotizacionId}</span>
      </nav>

      {cargando ? (
        <p className="mt-4 text-sm text-acero-500">Cargando cotización…</p>
      ) : error ? (
        <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
      ) : cotizacion ? (
        <>
          <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-lg font-semibold text-acero-900">{cotizacion.cliente_nombre}</h1>
            </div>
            <div className="text-right">
              <EstadoCotizacionBadge estado={cotizacion.estado} cancelada={cancelada} />
              {cotizacion.numero_proforma && (
                <p className="mt-1 text-xs text-acero-500">Proforma {cotizacion.numero_proforma}</p>
              )}
              {cotizacion.enviada_at && (
                <p className="mt-1 text-xs text-acero-500">Enviada el {fechaHora(cotizacion.enviada_at)}: ya no se puede corregir.</p>
              )}
              {cotizacion.cancelada_at && (
                <p className="mt-1 text-xs text-acero-500">{cerrarFrase(`Cancelada el ${fechaHora(cotizacion.cancelada_at)}`)}</p>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button type="button" onClick={() => void verProforma()} disabled={descargando !== null} className={BOTON_DESCARGA}>
                  {descargando === "ver" ? "Abriendo…" : "Ver PDF"}
                </button>
                <button
                  type="button"
                  onClick={() => void descargarProforma("pdf")}
                  disabled={descargando !== null}
                  className={BOTON_DESCARGA}
                >
                  {descargando === "pdf" ? "Descargando…" : "Descargar PDF"}
                </button>
                <button
                  type="button"
                  onClick={() => void descargarProforma("xlsx")}
                  disabled={descargando !== null}
                  className={BOTON_DESCARGA}
                >
                  {descargando === "xlsx" ? "Descargando…" : "Descargar Excel"}
                </button>
              </div>
              {!cancelada && (
                <div className="mt-2">
                  <EnvioProforma
                    cotizacion={cotizacion}
                    deshabilitado={editando || cancelandoProyecto || eliminando}
                    onEnviada={(actualizada, aviso) => {
                      setCotizacion(actualizada);
                      setAvisoEdicion({ tipo: "ok", texto: aviso });
                    }}
                  />
                </div>
              )}
              <div className="mt-3 flex justify-end gap-4">
                {puedeCancelar && (
                  <button
                    type="button"
                    onClick={() => setConfirmandoCancelar(true)}
                    disabled={editando || eliminando || cancelandoProyecto}
                    className="text-sm font-medium text-acero-600 hover:underline disabled:opacity-50"
                  >
                    {cancelandoProyecto ? "Cancelando…" : "Cancelar proyecto"}
                  </button>
                )}
                {puedeEditar && cotizacion.proyecto_id !== null && (
                  <button
                    type="button"
                    onClick={() => setConfirmandoEliminar(true)}
                    disabled={editando || eliminando || cancelandoProyecto}
                    className="text-sm font-medium text-red-600 hover:underline disabled:opacity-50"
                  >
                    {eliminando ? "Eliminando…" : "Eliminar proyecto"}
                  </button>
                )}
              </div>
            </div>
          </div>

          {avisoEdicion && (
            <div
              role={avisoEdicion.tipo === "error" ? "alert" : "status"}
              className={[
                "mt-3 rounded-md border px-3 py-2 text-sm",
                avisoEdicion.tipo === "error" ? "border-red-200 bg-red-50 text-red-700" : "border-green-200 bg-green-50 text-green-800",
              ].join(" ")}
            >
              {avisoEdicion.texto}
            </div>
          )}

          {errorDescarga && (
            <div className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {errorDescarga}
            </div>
          )}

          {lineaTiempo && (
            <section className="mt-4 rounded-md border border-acero-200 bg-superficie p-4">
              {/* Sin el enlace al despacho y la recepción: aquí se consulta la proforma (revisión del 16 de diciembre) */}
              <h2 className="text-sm font-semibold text-acero-900">Estado de la propuesta</h2>
              <div className="mt-4">
                <LineaTiempoPropuesta eventos={lineaTiempo} cancelada={cancelada} />
              </div>
            </section>
          )}

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <section className="rounded-md border border-acero-200 bg-superficie p-4">
              <h2 className="text-sm font-semibold text-acero-900">Cliente</h2>
              <dl className="mt-3 space-y-1 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-acero-500">Correo</dt>
                  <dd className="text-acero-800">{cotizacion.cliente_email ?? "—"}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-acero-500">Teléfono</dt>
                  <dd className="text-acero-800">{cotizacion.cliente_telefono ?? "—"}</dd>
                </div>
              </dl>
            </section>

            <section className="rounded-md border border-acero-200 bg-superficie p-4">
              <h2 className="text-sm font-semibold text-acero-900">Proyecto</h2>
              <dl className="mt-3 space-y-1 text-sm">
                <div className="flex justify-between gap-4">
                  <dt className="text-acero-500">Nombre</dt>
                  <dd className="text-acero-800">{cotizacion.proyecto_nombre ?? "—"}</dd>
                </div>
                <div className="flex justify-between gap-4">
                  <dt className="text-acero-500">Emitida</dt>
                  <dd className="text-acero-800">{fechaHora(cotizacion.created_at)}</dd>
                </div>
              </dl>
            </section>
          </div>

          <section className="mt-4 overflow-hidden rounded-md border border-acero-200 bg-superficie">
            <h2 className="border-b border-acero-200 bg-acero-50 px-5 py-3 text-sm font-semibold text-acero-900">
              Ítems cotizados
            </h2>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-acero-500">
                <tr>
                  <th className="px-4 py-1.5 font-medium">Paneles en el largo (L)</th>
                  <th className="px-4 py-1.5 font-medium">Paneles en el ancho (A)</th>
                  <th className="px-4 py-1.5 font-medium">Bloques iguales (B)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-acero-100">
                {cotizacion.items.map((item, i) => (
                  <tr key={i}>
                    <td className="px-4 py-1.5 text-acero-700">{item.paneles_largo}</td>
                    <td className="px-4 py-1.5 text-acero-700">{item.paneles_ancho}</td>
                    <td className="px-4 py-1.5 text-acero-700">{item.bloques}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <PlantaCotizacion cotizacionId={cotizacion.id} />

          {editando ? (
            <EdicionCotizacion
              cotizacion={cotizacion}
              onCancelar={() => setEditando(false)}
              onTerminar={(actualizada, errorGuardado) => {
                setCotizacion(actualizada);
                setEditando(false);
                setAvisoEdicion(
                  errorGuardado
                    ? { tipo: "error", texto: `${errorGuardado.replace(/\.$/, "")}. Abajo está la cotización como quedó.` }
                    : { tipo: "ok", texto: "Cotización corregida: el PDF y el Excel ya salen con los valores nuevos." },
                );
              }}
            />
          ) : (
            <>
          <section className="mt-4 overflow-hidden rounded-md border border-acero-200 bg-superficie">
            {/* El botón va junto a lo que corrige (revisión del 16 de diciembre) */}
            <div className="flex items-center justify-between gap-3 border-b border-acero-200 bg-acero-50 px-4 py-1.5">
              <h2 className="py-1 text-sm font-semibold text-acero-900">Materiales</h2>
              {puedeEditar && (
                <button
                  type="button"
                  onClick={() => {
                    setAvisoEdicion(null);
                    setEditando(true);
                  }}
                  className="rounded-md border border-solar-500 px-3 py-1.5 text-sm font-semibold text-solar-700 hover:bg-solar-50"
                >
                  Editar cotización
                </button>
              )}
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase tracking-wide text-acero-500">
                <tr>
                  <th className="px-4 py-1.5 font-medium">Código</th>
                  <th className="px-4 py-1.5 font-medium">Material</th>
                  <th className="px-4 py-1.5 text-right font-medium">Cantidad</th>
                  <th className="px-4 py-1.5 text-right font-medium">Precio unitario</th>
                  <th className="px-4 py-1.5 text-right font-medium">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-acero-100">
                {cotizacion.materiales.map((m) => (
                  <tr key={m.material_id}>
                    <td className="px-4 py-1.5 font-mono text-xs text-acero-500">{m.codigo}</td>
                    <td className="px-4 py-1.5 text-acero-700">
                      {m.nombre} <span className="text-acero-400">({m.unidad})</span>
                    </td>
                    <td className="px-4 py-1.5 text-right text-acero-700">
                      {formatoCantidad(m.cantidad)}
                      {m.cantidad_calculada != null && m.cantidad_calculada !== m.cantidad && (
                        <span className="block text-xs text-acero-400">El sistema calculó {formatoCantidad(m.cantidad_calculada)}</span>
                      )}
                      {m.cantidad_calculada === null && <span className="block text-xs text-acero-400">agregado a mano</span>}
                    </td>
                    <td className="px-4 py-1.5 text-right text-acero-700">{formatoMoneda(m.precio_unitario)}</td>
                    <td className="px-4 py-1.5 text-right font-medium text-acero-800">
                      {formatoMoneda(m.cantidad * Number(m.precio_unitario))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="mt-4 flex justify-end">
            <dl className="w-full max-w-xs space-y-1 text-sm sm:w-72">
              <div className="flex justify-between">
                <dt className="text-acero-500">Subtotal</dt>
                <dd className="text-acero-800">{formatoMoneda(cotizacion.subtotal)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-acero-500">IVA ({cotizacion.iva_porcentaje === null ? "—" : formatoPorcentaje.format(Number(cotizacion.iva_porcentaje))} %)</dt>
                <dd className="text-acero-800">{formatoMoneda(cotizacion.iva_monto)}</dd>
              </div>
              <div className="flex justify-between border-t border-acero-200 pt-1 text-base font-semibold">
                <dt className="text-acero-900">Total</dt>
                <dd className="text-acero-900">{formatoMoneda(cotizacion.total)}</dd>
              </div>
            </dl>
          </section>

          <CondicionesCotizacion cotizacion={cotizacion} />
            </>
          )}
        </>
      ) : null}

      {confirmandoCancelar && cotizacion && (
        <DialogoConfirmar
          titulo={`¿Cancelar ${cotizacion.proyecto_nombre ?? "esta cotización"}?`}
          mensaje="La proforma queda en el historial como cancelada, pero ya no se podrá enviar, corregir ni despachar. No se puede deshacer."
          confirmar="Cancelar proyecto"
          volver="Volver"
          onConfirmar={() => void unaVez("cancelar", () => cancelarProyecto(cotizacion.id))}
          onCancelar={() => setConfirmandoCancelar(false)}
        />
      )}

      {confirmandoEliminar && cotizacion && cotizacion.proyecto_id !== null && (
        <DialogoConfirmar
          titulo={`¿Eliminar ${cotizacion.proyecto_nombre ?? "el proyecto"}?`}
          mensaje={`Se borra el proyecto con su diseño y la proforma ${cotizacion.numero_proforma ?? ""}. Si ya se la entregaste al cliente por otro medio, vuelve y usa Cancelar proyecto. No se puede deshacer.`}
          confirmar="Eliminar proyecto"
          volver="Volver"
          onConfirmar={() => void unaVez("eliminar", () => eliminar(cotizacion.proyecto_id as number))}
          onCancelar={() => setConfirmandoEliminar(false)}
        />
      )}
    </div>
  );
}
