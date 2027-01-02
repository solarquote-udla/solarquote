/**
 * Despacho en planta (RF-14).
 *
 * Como en el prototipo (Pantalla 7): a la izquierda las cotizaciones por
 * despachar; a la derecha el lote de la seleccionada, con todos sus
 * materiales menos la logística. El encargado escribe cuánto sale de cada
 * uno y el sistema dice si va completo o cuánto falta (Santiago, 30/12).
 * En las varillas puede ayudarse con una foto: la IA cuenta los círculos
 * visibles y el conteo llena la cantidad, que él revisa y corrige.
 *
 * Si alguna cantidad difiere de la cotizada, la justificación es
 * obligatoria. Al confirmar, la propuesta pasa a despachada (RF-16) y se
 * abre el reporte. Lo que no salió se envía después en otro despacho,
 * desde esta misma pantalla.
 */

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { EstadoCotizacionBadge } from "@/components/EstadoCotizacionBadge";
import { ListaCotizacionesValidacion } from "@/components/ListaCotizacionesValidacion";
import { AuthContext } from "@/context/AuthContext";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useCambiosSinGuardar } from "@/hooks/useCambiosSinGuardar";
import { mensajeDeError } from "@/services/api";
import {
  confirmarDespacho,
  contarVarillas,
  EXTENSIONES_FOTO,
  listarPorDespachar,
  MAXIMO_FOTOS,
  obtenerValidacion,
  problemaDeLaFoto,
} from "@/services/validacion";
import { EstadoCotizacion, type MaterialAValidar, type Validacion } from "@/types/api";
import { formatoCantidad } from "@/utils/dinero";
import { cerrarFrase, fechaHora } from "@/utils/fechas";

const CAMPO =
  "control-tactil texto-control w-full rounded-md border bg-acero-50 px-3 py-2 text-acero-900 placeholder:text-acero-500 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500 disabled:opacity-50";
const BORDE_CONTROL = "border-acero-400 claro:border-acero-500";
const BOTON_SECUNDARIO = `control-tactil rounded-md border px-4 text-sm text-acero-700 hover:bg-acero-100 disabled:opacity-50 ${BORDE_CONTROL}`;
const ETIQUETA = "block text-xs font-medium text-acero-600";
const TARJETA = "p-4";
const TITULO_TARJETA = "text-xs font-semibold tracking-wider text-acero-400";


interface FotoLote {
  clave: number;
  archivo: File;
  materialId: number;
  estado: "contando" | "contada" | "sin-conteo";
  conteo: number | null;
  confianza: number | null;
  mensaje: string | null;
}

const esCantidad = (texto: string) => /^\d+$/.test(texto.trim());

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div>
      <dt className="text-xs text-acero-500">{titulo}</dt>
      <dd className="font-medium text-acero-800">{valor}</dd>
    </div>
  );
}

/** Lo que dice el sistema de cada material: completo, cuánto falta o cuánto va de más */
function EstadoEnvio({ diferencia }: { diferencia: number | null }) {
  if (diferencia === null) return <span className="text-sm text-acero-400">—</span>;
  if (diferencia === 0) {
    return <span className="rounded-sm bg-green-100 px-1.5 py-px text-xs font-medium text-green-800">✓ Completo</span>;
  }
  return (
    <span className="rounded-sm bg-amber-100 px-1.5 py-px text-xs font-medium tabular-nums text-amber-900">
      {diferencia < 0 ? `Falta enviar ${formatoCantidad(-diferencia)}` : `${formatoCantidad(diferencia)} de más`}
    </span>
  );
}

export function DespachoPage() {
  const { cotizacionId: parametro } = useParams();
  const id = parametro ? Number(parametro) : null;
  const cotizacionId = id !== null && Number.isInteger(id) && id > 0 ? id : null;

  return (
    <div className="w-full">
      <nav className="text-xs text-acero-500">
        <span>Operaciones</span>
        <span className="mx-1.5">/</span>
        <span>Validación de materiales</span>
        <span className="mx-1.5">/</span>
        <span className="text-acero-700">Despacho en planta</span>
      </nav>
      <h1 className="mt-1 text-lg font-semibold text-acero-900">Despacho en planta</h1>
      <p className="mt-1 text-sm text-acero-500">Valida el lote antes de enviarlo al cliente.</p>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[20rem_1fr]">
        {/* min-w-0: sin esto, la tabla de materiales estira la grilla y en el celular la página se sale por el costado.
            Con un lote elegido, en el celular el lote va primero y la lista queda debajo */}
        <aside className={`min-w-0 ${cotizacionId === null ? "" : "order-2 lg:order-none"}`}>
          <ListaCotizacionesValidacion
            titulo="COTIZACIÓN A DESPACHAR"
            cargar={listarPorDespachar}
            rutaDe={(c) => `/validacion/despacho/${c}`}
            seleccionada={cotizacionId}
            vacio="No hay cotizaciones por despachar."
            conFechas
          />
        </aside>
        <section
          className={`min-w-0 divide-y divide-acero-200 rounded-md border border-acero-200 bg-superficie ${cotizacionId === null ? "" : "order-1 lg:order-none"}`}
        >
          {cotizacionId === null ? (
            <div className={`${TARJETA} text-sm text-acero-500`}>Selecciona una cotización para validar su lote.</div>
          ) : (
            // La clave reinicia el formulario al cambiar de cotización
            <LoteDespacho key={cotizacionId} cotizacionId={cotizacionId} />
          )}
        </section>
      </div>
    </div>
  );
}

/** El lote de una cotización: fotos, cantidades, trazabilidad y confirmación. */
function LoteDespacho({ cotizacionId }: { cotizacionId: number }) {
  const navegar = useNavigate();
  const unaVez = useAccionUnica();
  // El encargado lo pone el backend con la sesión; aquí solo se muestra
  const usuario = useContext(AuthContext)?.usuario ?? null;

  const [validacion, setValidacion] = useState<Validacion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);

  /** Cantidades que el encargado escribió a mano; las de las varillas también pueden salir del conteo */
  const [editadas, setEditadas] = useState<Record<number, string>>({});
  const [destino, setDestino] = useState("");
  const [justificacion, setJustificacion] = useState("");
  const [fotos, setFotos] = useState<FotoLote[]>([]);
  const [materialFoto, setMaterialFoto] = useState<number | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entrada = useRef<HTMLInputElement>(null);
  const siguienteClave = useRef(1);

  useEffect(() => {
    let cancelado = false;
    obtenerValidacion(cotizacionId)
      .then((v) => {
        if (cancelado) return;
        setValidacion(v);
        setDestino(v.destino_sugerido ?? v.proyecto_nombre ?? "");
        const varilla = v.materiales.find((m) => m.se_cuenta && m.falta_despachar > 0);
        setMaterialFoto(varilla?.material_id ?? null);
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

  const cancelada = Boolean(validacion?.cancelada_at);
  const despachos = validacion?.despachos ?? [];
  /** Lo que todavía falta por enviar: en el primer despacho, todo lo cotizado menos la logística */
  const materiales = useMemo(
    () => (validacion?.materiales ?? []).filter((m) => m.se_despacha && m.falta_despachar > 0),
    [validacion],
  );
  const varillas = materiales.filter((m) => m.se_cuenta);
  const porDespachar =
    !cancelada &&
    (validacion?.estado === EstadoCotizacion.COTIZADA ||
      (validacion?.estado === EstadoCotizacion.DESPACHADA && materiales.length > 0));

  /** Suma de lo que contó la IA en las fotos de cada material */
  const conteoPorMaterial = useMemo(() => {
    const suma: Record<number, number> = {};
    for (const f of fotos) {
      if (f.conteo !== null) suma[f.materialId] = (suma[f.materialId] ?? 0) + f.conteo;
    }
    return suma;
  }, [fotos]);

  /** Lo que se envía de cada material: lo escrito a mano o, si no, lo que contó la IA. Vacío: no sale en este despacho */
  const valorDe = (materialId: number): string =>
    editadas[materialId] ?? (conteoPorMaterial[materialId] !== undefined ? String(conteoPorMaterial[materialId]) : "");
  const enviadas = (m: MaterialAValidar) => Number(valorDe(m.material_id).trim() || 0);

  /** Un conteo nuevo o una foto quitada vuelven a mandar sobre lo escrito a mano */
  function soltarEdicion(materialId: number) {
    setEditadas((actuales) => {
      const resto = { ...actuales };
      delete resto[materialId];
      return resto;
    });
  }

  const mal = materiales.some((m) => valorDe(m.material_id).trim() !== "" && !esCantidad(valorDe(m.material_id)));
  const nadaPorEnviar = mal || materiales.every((m) => enviadas(m) === 0);
  /** Con todo vacío no hay despacho que justificar todavía */
  const diferencias = nadaPorEnviar ? [] : materiales.filter((m) => enviadas(m) !== m.falta_despachar);
  const faltantes = diferencias.filter((m) => enviadas(m) < m.falta_despachar);
  const sobrantes = diferencias.filter((m) => enviadas(m) > m.falta_despachar);

  const hayCambios =
    porDespachar &&
    !enviando &&
    (fotos.length > 0 ||
      justificacion.trim() !== "" ||
      Object.keys(editadas).length > 0);
  const permitirSalida = useCambiosSinGuardar(hayCambios);

  const impedimento = !validacion
    ? "Selecciona una cotización."
    : materiales.length === 0
      ? "Esta cotización no tiene materiales para despachar."
      : mal
        ? "Las cantidades deben ser números enteros, sin puntos ni letras."
        : fotos.some((f) => f.estado === "contando")
          ? "Espera a que termine el conteo de las fotos."
          : nadaPorEnviar
            ? "Escribe cuánto se envía de al menos un material."
            : !destino.trim()
              ? "Indica el destino del lote."
              : diferencias.length > 0 && !justificacion.trim()
                ? "Hay cantidades distintas a las cotizadas: escribe la justificación."
                : null;

  async function agregarFoto(lista: FileList | null) {
    const archivo = lista?.[0];
    if (!archivo || !validacion || materialFoto === null) return;
    const problema = problemaDeLaFoto(archivo);
    if (problema) {
      setError(problema);
      return;
    }
    if (fotos.length >= MAXIMO_FOTOS) {
      setError(`Se admiten hasta ${MAXIMO_FOTOS} fotos por despacho.`);
      return;
    }
    setError(null);
    const clave = siguienteClave.current++;
    const materialId = materialFoto;
    setFotos((actuales) => [
      ...actuales,
      { clave, archivo, materialId, estado: "contando", conteo: null, confianza: null, mensaje: null },
    ]);
    try {
      const conteo = await contarVarillas(validacion.cotizacion_id, archivo);
      setFotos((actuales) =>
        actuales.map((f) =>
          f.clave === clave
            ? {
                ...f,
                estado: "contada" as const,
                conteo: conteo.cantidad,
                confianza: conteo.confianza,
                mensaje: conteo.advertencias.join(" ") || null,
              }
            : f,
        ),
      );
      soltarEdicion(materialId);
    } catch (e) {
      const mensaje = mensajeDeError(e, "No se pudo contar la foto");
      setFotos((actuales) =>
        actuales.map((f) =>
          f.clave === clave
            ? { ...f, estado: "sin-conteo" as const, mensaje: `${mensaje} La foto queda como evidencia.` }
            : f,
        ),
      );
    }
  }

  function quitarFoto(foto: FotoLote) {
    setFotos((actuales) => actuales.filter((f) => f.clave !== foto.clave));
    if (foto.conteo !== null) soltarEdicion(foto.materialId);
  }

  async function confirmar() {
    if (!validacion || impedimento) return;
    setError(null);
    setEnviando(true);
    try {
      await confirmarDespacho(
        validacion.cotizacion_id,
        {
          numero: despachos.length + 1,
          destino: destino.trim(),
          justificacion: justificacion.trim() || null,
          items: materiales.map((m) => ({
            material_id: m.material_id,
            cantidad_despachada: enviadas(m),
            conteo_ia: conteoPorMaterial[m.material_id] ?? null,
          })),
          fotos: fotos.map((f) => ({ material_id: f.materialId, conteo_ia: f.conteo })),
        },
        fotos.map((f) => f.archivo),
      );
      permitirSalida();
      void navegar(`/validacion/seguimiento/${validacion.cotizacion_id}`);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo registrar el despacho"));
      setEnviando(false);
    }
  }

  const ultimoDespacho = despachos.at(-1);
  const codigoDe = (materialId: number) =>
    validacion?.materiales.find((m) => m.material_id === materialId)?.codigo ?? "";

  if (cargando) return <p className="p-4 text-sm text-acero-500">Cargando cotización…</p>;
  if (errorCarga || !validacion) {
    return (
      <p role="alert" className="flex items-start gap-2 border-l-4 border-l-red-600 bg-red-50 p-4 text-sm text-red-700">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="10" cy="10" r="8" />
          <path d="M10 6v5M10 14h.01" strokeLinecap="round" />
        </svg>
        <span>{errorCarga ?? "No se encontró la cotización."}</span>
      </p>
    );
  }

  return (
    <>
      <div className={`${TARJETA} flex flex-wrap items-start justify-between gap-3`}>
        <div>
          <p className="font-mono text-sm text-solar-700">{validacion.numero_proforma}</p>
          <p className="text-lg font-semibold text-acero-900">{validacion.cliente_nombre}</p>
          {validacion.proyecto_nombre && <p className="text-sm text-acero-500">{validacion.proyecto_nombre}</p>}
        </div>
        <EstadoCotizacionBadge estado={validacion.estado} cancelada={Boolean(validacion.cancelada_at)} />
      </div>

      {!porDespachar ? (
        <div className={TARJETA}>
          <p className="text-sm text-acero-700">
            {cancelada
              ? "Esta propuesta está cancelada: el lote no se despacha."
              : cerrarFrase(
                  `Este lote ya se despachó${ultimoDespacho ? ` el ${fechaHora(ultimoDespacho.created_at)}` : ""}`,
                )}
          </p>
          {(!cancelada || ultimoDespacho) && (
            <Link
              to={`/validacion/seguimiento/${validacion.cotizacion_id}`}
              className="mt-3 inline-block text-sm font-semibold text-solar-700 hover:underline"
            >
              Ver el reporte de despacho
            </Link>
          )}
        </div>
      ) : (
        <>
          {error && (
            <div role="alert" className="flex items-start gap-2 border-l-4 border-l-red-600 bg-red-50 px-4 py-3 text-sm text-red-700">
              <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="10" cy="10" r="8" />
                <path d="M10 6v5M10 14h.01" strokeLinecap="round" />
              </svg>
              <span>{error}</span>
            </div>
          )}

          {despachos.length > 0 && (
            <div className="border-l-4 border-l-amber-600 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-semibold">Este lote no salió completo</p>
              <p className="mt-1">
                Ya tiene {despachos.length === 1 ? "1 despacho registrado" : `${despachos.length} despachos registrados`}.
                Abajo está lo que falta por enviar.{" "}
                <Link
                  to={`/validacion/seguimiento/${validacion.cotizacion_id}`}
                  className="font-semibold underline hover:no-underline"
                >
                  Ver lo que ya salió
                </Link>
              </p>
            </div>
          )}

          {varillas.length > 0 && (
            <>
              <div className="border-l-4 border-l-sky-800 bg-sky-50 px-4 py-3 text-sm text-sky-800">
                <p className="font-semibold">Cómo fotografiar el lote</p>
                <p className="mt-1">
                  Fotografía de frente los extremos de las varillas, con buena luz. La IA cuenta los círculos visibles y el
                  resultado llena la cantidad despachada de ese material; revísala antes de confirmar. Si el atado no entra
                  en una foto, sube varias: los conteos se suman.
                </p>
              </div>

              <div className={TARJETA}>
                <h2 className={TITULO_TARJETA}>FOTOS DEL LOTE</h2>
                <div className="mt-3 flex flex-wrap items-end gap-3">
                  <label className={`${ETIQUETA} min-w-48 flex-1`}>
                    Material de la foto
                    <select
                      className={`mt-1 ${CAMPO} ${BORDE_CONTROL}`}
                      value={materialFoto ?? ""}
                      onChange={(e) => setMaterialFoto(Number(e.target.value))}
                    >
                      {varillas.map((m) => (
                        <option key={m.material_id} value={m.material_id}>
                          {m.codigo} · {m.nombre}
                        </option>
                      ))}
                    </select>
                  </label>
                  <input
                    ref={entrada}
                    type="file"
                    className="hidden"
                    data-testid="foto-lote"
                    accept={EXTENSIONES_FOTO.join(",")}
                    onChange={(e) => {
                      void agregarFoto(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => entrada.current?.click()}
                    disabled={fotos.length >= MAXIMO_FOTOS}
                    className={`w-full sm:w-auto ${BOTON_SECUNDARIO}`}
                  >
                    Agregar foto
                  </button>
                </div>
                <p className="mt-2 text-xs text-acero-500">JPG o PNG de hasta 10 MB · hasta {MAXIMO_FOTOS} fotos.</p>

                {fotos.length > 0 && (
                  <ul className="mt-3 divide-y divide-acero-100 rounded-md border border-acero-200">
                    {fotos.map((f) => (
                      <li key={f.clave} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                        <div>
                          <p className="text-acero-800">
                            {f.archivo.name} <span className="text-acero-500">· {codigoDe(f.materialId)}</span>
                          </p>
                          {f.estado === "contando" && <p className="text-xs text-solar-700">Contando con IA…</p>}
                          {f.estado === "contada" && (
                            <p className="text-xs text-acero-600">
                              IA: {f.conteo} varillas
                              {f.confianza !== null && ` · confianza ${Math.round(f.confianza * 100)} %`}
                            </p>
                          )}
                          {f.mensaje && <p className="text-xs text-amber-800">{f.mensaje}</p>}
                        </div>
                        <button
                          type="button"
                          onClick={() => quitarFoto(f)}
                          disabled={f.estado === "contando"}
                          className="control-tactil px-2 text-sm text-red-700 hover:underline disabled:opacity-50 sm:text-xs"
                        >
                          Quitar
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}

          <div>
            <div className="border-b border-acero-200 px-4 py-3">
              <h2 className={TITULO_TARJETA}>MATERIALES DEL LOTE</h2>
              <p className="mt-1 text-xs text-acero-500">
                Escribe cuánto sale de cada material. Lo que dejes vacío queda pendiente por enviar.
              </p>
            </div>
            <ul className="divide-y divide-acero-200">
              {materiales.map((m) => {
                const valor = valorDe(m.material_id);
                const valida = valor.trim() === "" || esCantidad(valor);
                const conteo = conteoPorMaterial[m.material_id];
                return (
                  <li
                    key={m.material_id}
                    data-testid={`fila-${m.codigo}`}
                    className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[1fr_auto_8.5rem] md:items-center"
                  >
                    <p className="min-w-0 text-sm text-acero-700">
                      <span className="font-mono text-xs text-acero-500">{m.codigo}</span>
                      <span className="block">{m.nombre}</span>
                    </p>
                    <p className="text-right md:order-last">
                      <EstadoEnvio diferencia={valida ? enviadas(m) - m.falta_despachar : null} />
                    </p>
                    <div className="col-span-2 flex flex-wrap items-end gap-x-4 gap-y-2 md:col-span-1">
                      <dl className="flex gap-x-4 text-right text-sm tabular-nums">
                        <Dato titulo="Cotizada" valor={formatoCantidad(m.cantidad)} />
                        {m.despachada > 0 && <Dato titulo="Ya enviada" valor={formatoCantidad(m.despachada)} />}
                        {conteo !== undefined && <Dato titulo="Conteo IA" valor={formatoCantidad(conteo)} />}
                      </dl>
                      <div className="ml-auto flex items-end gap-2">
                        <label className={ETIQUETA}>
                          Se envía
                          <input
                            aria-label={`Despachada ${m.codigo}`}
                            inputMode="numeric"
                            aria-invalid={valida ? undefined : true}
                            aria-describedby={valida ? undefined : "impedimento-despacho"}
                            value={valor}
                            onChange={(e) => setEditadas((c) => ({ ...c, [m.material_id]: e.target.value }))}
                            className={`control-tactil texto-control mt-1 block w-24 rounded-md border px-2 py-1 text-right tabular-nums text-acero-900 ${
                              valida ? `bg-acero-50 ${BORDE_CONTROL}` : "border-red-400 bg-red-50 ring-1 ring-red-400"
                            }`}
                          />
                        </label>
                        <button
                          type="button"
                          aria-label={`Enviar todo ${m.codigo}`}
                          onClick={() => setEditadas((c) => ({ ...c, [m.material_id]: String(m.falta_despachar) }))}
                          className={`w-32 whitespace-nowrap ${BOTON_SECUNDARIO}`}
                        >
                          Todo ({formatoCantidad(m.falta_despachar)})
                        </button>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className={TARJETA}>
            <h2 className={TITULO_TARJETA}>TRAZABILIDAD DEL LOTE</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className={`${ETIQUETA} sm:col-span-2`}>
                Encargado de empaque y calidad
                <p className="mt-1 text-sm text-acero-900">{usuario?.nombre ?? "El usuario conectado"}</p>
              </div>
              <label className={`${ETIQUETA} sm:col-span-2`}>
                Destino *
                <input
                  className={`mt-1 ${CAMPO} ${BORDE_CONTROL}`}
                  value={destino}
                  maxLength={200}
                  placeholder="Proyecto o dirección de entrega"
                  onChange={(e) => setDestino(e.target.value)}
                />
              </label>
              <label className={`${ETIQUETA} sm:col-span-2`}>
                Justificación de diferencias {diferencias.length > 0 ? "*" : "(solo si alguna cantidad difiere)"}
                <textarea
                  aria-required={diferencias.length > 0 ? true : undefined}
                  aria-invalid={diferencias.length > 0 && !justificacion.trim() ? true : undefined}
                  aria-describedby={diferencias.length > 0 ? "diferencias-despacho" : undefined}
                  className={`mt-1 ${CAMPO} ${diferencias.length > 0 && !justificacion.trim() ? "border-amber-400 ring-1 ring-amber-400" : BORDE_CONTROL}`}
                  rows={3}
                  maxLength={2000}
                  value={justificacion}
                  placeholder="Por qué sale una cantidad distinta a la cotizada"
                  onChange={(e) => setJustificacion(e.target.value)}
                />
              </label>
            </div>
            {diferencias.length > 0 && (
              <div id="diferencias-despacho" className="mt-2 space-y-1 text-sm text-amber-800">
                {faltantes.length > 0 && (
                  <p>
                    Falta enviar:{" "}
                    {faltantes.map((m) => `${formatoCantidad(m.falta_despachar - enviadas(m))} ${m.codigo}`).join(", ")}.
                    Queda pendiente para otro despacho.
                  </p>
                )}
                {sobrantes.length > 0 && (
                  <p>
                    Va de más:{" "}
                    {sobrantes.map((m) => `${formatoCantidad(enviadas(m) - m.falta_despachar)} ${m.codigo}`).join(", ")}.
                  </p>
                )}
              </div>
            )}
          </div>

          {/* En el celular queda fija abajo, al alcance del pulgar */}
          <div className="sticky -bottom-4 z-10 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-b-md bg-superficie px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:static sm:pb-3">
            {impedimento && (
              <p id="impedimento-despacho" className="w-full text-xs text-acero-500 sm:w-auto">
                {impedimento}
              </p>
            )}
            <button
              type="button"
              onClick={() => void unaVez("despachar", confirmar)}
              disabled={impedimento !== null || enviando}
              title={impedimento ?? undefined}
              className="control-tactil w-full rounded-md bg-solar-500 px-4 text-sm font-semibold texto-sobre-solar transition hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {enviando ? "Registrando…" : "Confirmar despacho"}
            </button>
          </div>
        </>
      )}
    </>
  );
}
