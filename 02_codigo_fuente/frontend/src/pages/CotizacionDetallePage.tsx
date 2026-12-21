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
 * unitarios (pedido de Joseph del 7 de diciembre). Al
 * enviarla por correo o WhatsApp se pide confirmar, porque desde ahí ya no
 * se puede corregir.
 */

import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import { DialogoConfirmar } from "@/components/DialogoConfirmar";
import { EdicionCotizacion } from "@/components/EdicionCotizacion";
import { EstadoCotizacionBadge } from "@/components/EstadoCotizacionBadge";
import { LineaTiempoPropuesta } from "@/components/LineaTiempoPropuesta";
import { PlantaCotizacion } from "@/components/PlantaCotizacion";
import { mensajeDeError } from "@/services/api";
import { marcarCotizacionEnviada, obtenerCotizacion, obtenerProformaExcel, obtenerProformaWord } from "@/services/cotizaciones";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAuth } from "@/hooks/useAuth";
import { obtenerValidacion } from "@/services/validacion";
import { CondicionesCotizacion } from "@/components/CondicionesCotizacion";
import { EstadoCotizacion, Permiso, type CotizacionDetalle, type EventoEstado } from "@/types/api";
import { formatoCantidad, formatoMoneda } from "@/utils/dinero";
import { fechaHora } from "@/utils/fechas";
import { enlaceCorreoProforma, enlaceWhatsappProforma, nombreArchivoProforma, problemaWhatsapp } from "@/utils/proforma";

const formatoPorcentaje = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 2 });

const BOTON_DESCARGA =
  "rounded-md border border-acero-300 px-4 py-2 text-center text-sm text-acero-700 hover:bg-acero-100 disabled:cursor-not-allowed disabled:opacity-50";
const BOTON_ENVIO =
  "rounded-md border border-acero-300 px-4 py-2 text-center text-sm text-acero-700 hover:bg-acero-100 aria-disabled:cursor-not-allowed aria-disabled:opacity-50 aria-disabled:pointer-events-none";

/** Ruta por la que se llegó al detalle (con los filtros del historial activos) */
interface EstadoNavegacion {
  volverA?: string;
}

export function CotizacionDetallePage() {
  const { cotizacionId } = useParams();
  const location = useLocation();
  const volverA = (location.state as EstadoNavegacion | null)?.volverA ?? "/historial?vista=cotizaciones";
  const navegar = useNavigate();
  // Vuelve a la pantalla de antes (la confirmación del proyecto, el historial...); si se abrió directo, al historial
  const volver = () => void (location.key !== "default" ? navegar(-1) : navegar(volverA));
  const [cotizacion, setCotizacion] = useState<CotizacionDetalle | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [descargando, setDescargando] = useState<"docx" | "xlsx" | null>(null);
  const [errorDescarga, setErrorDescarga] = useState<string | null>(null);
  const [lineaTiempo, setLineaTiempo] = useState<EventoEstado[] | null>(null);
  const correoHref = cotizacion ? enlaceCorreoProforma(cotizacion) : null;
  const whatsappHref = cotizacion ? enlaceWhatsappProforma(cotizacion) : null;
  const { tienePermiso } = useAuth();
  const unaVez = useAccionUnica();
  const [editando, setEditando] = useState(false);
  const [avisoEdicion, setAvisoEdicion] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [envio, setEnvio] = useState<"correo" | "whatsapp" | null>(null);
  const enviada = Boolean(cotizacion?.enviada_at);
  const puedeEditar =
    cotizacion !== null &&
    !enviada &&
    cotizacion.estado === EstadoCotizacion.COTIZADA &&
    (tienePermiso(Permiso.GENERAR_LAYOUT) || tienePermiso(Permiso.CARGAR_BOCETO));

  /** Antes del primer envío se confirma: desde ahí la cotización ya no se corrige. */
  function alEnviar(medio: "correo" | "whatsapp") {
    return (evento: React.MouseEvent<HTMLAnchorElement>) => {
      // Mientras se edita no se envía, tampoco con el teclado
      if (editando) {
        evento.preventDefault();
        return;
      }
      if (enviada) return;
      evento.preventDefault();
      setEnvio(medio);
    };
  }

  /**
   * Primero se marca como enviada y solo si eso funciona se abre el correo
   * o WhatsApp: así el cliente nunca recibe una versión que el sistema siga
   * dejando corregir. La pestaña de WhatsApp se abre vacía en el mismo clic
   * (si no, el navegador la bloquea) y se cierra si el servidor falla.
   */
  async function confirmarEnvio() {
    if (!cotizacion || !envio) return;
    const medio = envio;
    setEnvio(null);
    const ventana = medio === "whatsapp" ? window.open("", "_blank") : null;
    try {
      setCotizacion(await marcarCotizacionEnviada(cotizacion.id));
    } catch (e) {
      ventana?.close();
      setAvisoEdicion({ tipo: "error", texto: mensajeDeError(e, "No se pudo marcar la cotización como enviada") });
      return;
    }
    if (medio === "correo" && correoHref) window.location.href = correoHref;
    if (medio === "whatsapp" && whatsappHref) {
      if (ventana) {
        ventana.opener = null;
        ventana.location.href = whatsappHref;
      } else {
        window.open(whatsappHref, "_blank", "noreferrer");
      }
    }
  }

  async function descargarProforma(extension: "docx" | "xlsx") {
    if (!cotizacion) return;
    setDescargando(extension);
    setErrorDescarga(null);
    try {
      const blob = extension === "docx" ? await obtenerProformaWord(cotizacion.id) : await obtenerProformaExcel(cotizacion.id);
      const enlace = document.createElement("a");
      enlace.href = URL.createObjectURL(blob);
      enlace.download = nombreArchivoProforma(cotizacion, extension);
      enlace.click();
      URL.revokeObjectURL(enlace.href);
    } catch (e) {
      setErrorDescarga(mensajeDeError(e, "No se pudo descargar la proforma"));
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
          Historial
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
              <EstadoCotizacionBadge estado={cotizacion.estado} />
              {cotizacion.numero_proforma && (
                <p className="mt-1 text-xs text-acero-500">Proforma {cotizacion.numero_proforma}</p>
              )}
              {cotizacion.enviada_at && (
                <p className="mt-1 text-xs text-acero-500">Enviada el {fechaHora(cotizacion.enviada_at)}: ya no se puede corregir.</p>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void descargarProforma("docx")}
                  disabled={descargando !== null}
                  className={BOTON_DESCARGA}
                >
                  {descargando === "docx" ? "Descargando…" : "Descargar Word"}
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
              <div className="mt-2 flex justify-end gap-2">
                <a
                  href={editando ? undefined : (correoHref ?? undefined)}
                  tabIndex={editando ? -1 : undefined}
                  onClick={alEnviar("correo")}
                  aria-disabled={!correoHref || editando}
                  title={correoHref ? undefined : "El cliente no tiene correo registrado"}
                  className={BOTON_ENVIO}
                >
                  Enviar por correo
                </a>
                <a
                  href={editando ? undefined : (whatsappHref ?? undefined)}
                  tabIndex={editando ? -1 : undefined}
                  target={whatsappHref ? "_blank" : undefined}
                  rel="noreferrer"
                  onClick={alEnviar("whatsapp")}
                  aria-disabled={!whatsappHref || editando}
                  title={cotizacion ? (problemaWhatsapp(cotizacion) ?? undefined) : undefined}
                  className={BOTON_ENVIO}
                >
                  Enviar por WhatsApp
                </a>
              </div>
              <p className="mt-1 text-xs text-acero-400">Descarga el documento primero: no se adjunta solo.</p>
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-acero-900">Estado de la propuesta</h2>
                <Link
                  to={`/validacion/seguimiento/${cotizacion.id}`}
                  className="text-sm font-medium text-solar-700 hover:underline"
                >
                  Ver despacho y recepción
                </Link>
              </div>
              <div className="mt-4">
                <LineaTiempoPropuesta eventos={lineaTiempo} />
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
                    : { tipo: "ok", texto: "Cotización corregida: el Word y el Excel ya salen con los valores nuevos." },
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

      {envio && (
        <DialogoConfirmar
          titulo="¿Enviar la cotización?"
          mensaje="Al enviarla ya no se puede corregir. Descarga el documento antes: no se adjunta solo."
          confirmar={envio === "correo" ? "Enviar por correo" : "Enviar por WhatsApp"}
          tono="normal"
          onCancelar={() => setEnvio(null)}
          onConfirmar={() => void unaVez("enviar", confirmarEnvio)}
        />
      )}
    </div>
  );
}
