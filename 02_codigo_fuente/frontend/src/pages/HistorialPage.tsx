/**
 * Consultas (antes Historial, revisión del 16 de diciembre): un grupo del
 * menú con dos opciones, mismo permiso:
 *   - "Cotizaciones" (/consultas/cotizaciones): las cotizaciones emitidas,
 *     con filtros, paginación y detalle (RF-10). Sin elegir fechas, muestra
 *     la última semana.
 *   - "Proyectos en curso" (/consultas/proyectos): proyectos sin cotizar,
 *     para retomarlos en el paso en que quedaron o eliminarlos.
 *
 * /historial, la ruta de antes, lleva a la que corresponde con los mismos
 * filtros: así siguen sirviendo los enlaces de las demás pantallas.
 */

import { useEffect, useState } from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";

import { RUTA_PROYECTO_NUEVO, rutaPaso } from "@/components/asistente";
import { DialogoConfirmar } from "@/components/DialogoConfirmar";
import { EstadoCotizacionBadge } from "@/components/EstadoCotizacionBadge";
import { EstadoProyectoBadge } from "@/components/EstadoProyectoBadge";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAuth } from "@/hooks/useAuth";
import { useAvisos } from "@/hooks/useAvisos";
import { mensajeDeError } from "@/services/api";
import { listarCotizaciones, type FiltroEstado } from "@/services/cotizaciones";
import { eliminarProyecto, listarProyectos } from "@/services/proyectos";
import {
  ETIQUETAS_ESTADO_COTIZACION,
  EstadoCotizacion,
  EstadoProyecto,
  Permiso,
  type CotizacionResumen,
  type Proyecto,
} from "@/types/api";
import { formatoMoneda } from "@/utils/dinero";
import { rutaConfirmacionBoceto } from "@/utils/bocetos";
import { fechaHora, haceDiasISO } from "@/utils/fechas";
import { etiquetaRetomar, pasoParaRetomar } from "@/utils/proyectos";

type Vista = "en-curso" | "cotizaciones";

const RUTA_CONSULTA_COTIZACIONES = "/consultas/cotizaciones";
const RUTA_CONSULTA_PROYECTOS = "/consultas/proyectos";

/** Días que muestra Cotizaciones cuando no se eligió ninguna fecha */
const DIAS_POR_DEFECTO = 7;

/** /historial de antes: a Consultas, con los mismos filtros */
export function RedirigirHistorial() {
  const [parametros] = useSearchParams();
  const resto = new URLSearchParams(parametros);
  resto.delete("vista");
  const destino = parametros.get("vista") === "cotizaciones" ? RUTA_CONSULTA_COTIZACIONES : RUTA_CONSULTA_PROYECTOS;
  const consulta = resto.toString();
  return <Navigate to={consulta ? `${destino}?${consulta}` : destino} replace />;
}

export function HistorialPage({ vista }: { vista: Vista }) {
  const titulo = vista === "cotizaciones" ? "Cotizaciones" : "Proyectos en curso";
  return (
    <div className="mx-auto max-w-6xl">
      <nav className="text-sm text-acero-500">
        <span>Consultas</span>
        <span className="mx-2">/</span>
        <span className="text-acero-700">{titulo}</span>
      </nav>

      <h1 className="mt-2 text-2xl font-bold text-acero-900">{titulo}</h1>

      <div className="mt-6">{vista === "en-curso" ? <ProyectosEnCurso /> : <CotizacionesHistorial />}</div>
    </div>
  );
}

function ProyectosEnCurso() {
  const { tienePermiso } = useAuth();
  const [proyectos, setProyectos] = useState<Proyecto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [buscar, setBuscar] = useState("");
  const [porEliminar, setPorEliminar] = useState<Proyecto | null>(null);
  const [eliminando, setEliminando] = useState<number | null>(null);
  const avisos = useAvisos();
  const unaVez = useAccionUnica();

  useEffect(() => {
    let cancelado = false;
    listarProyectos()
      .then((lista) => {
        if (!cancelado) setProyectos(lista);
      })
      .catch((e) => {
        if (!cancelado) setErrorCarga(mensajeDeError(e, "No se pudieron cargar los proyectos"));
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  async function eliminar(p: Proyecto) {
    setPorEliminar(null);
    setEliminando(p.id);
    try {
      await eliminarProyecto(p.id);
      setProyectos((lista) => lista.filter((otro) => otro.id !== p.id));
      avisos.exito(`Se eliminó el proyecto ${p.nombre}.`);
    } catch (e) {
      avisos.error(mensajeDeError(e, "No se pudo eliminar el proyecto"));
    } finally {
      setEliminando(null);
    }
  }

  const texto = buscar.trim().toLowerCase();
  const sinCotizar = proyectos.filter((p) => p.estado !== EstadoProyecto.COTIZADO);
  const visibles = sinCotizar.filter(
    (p) => !texto || p.nombre.toLowerCase().includes(texto) || p.cliente.nombre.toLowerCase().includes(texto),
  );
  const puedeEditar = tienePermiso(Permiso.GENERAR_LAYOUT);
  // Los proyectos que llegaron como boceto del cliente se retoman en su confirmación (RF-04)
  const puedeBoceto = tienePermiso(Permiso.CARGAR_BOCETO);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-acero-500">Proyectos sin cotizar: retómalos en el paso en que quedaron</p>
        {puedeEditar && (
          <Link
            to={RUTA_PROYECTO_NUEVO}
            className="rounded-lg bg-solar-500 px-4 py-2 text-sm font-semibold text-acero-50 transition hover:bg-solar-600"
          >
            + Nuevo proyecto
          </Link>
        )}
      </div>

      <input
        type="search"
        className="mt-4 w-full max-w-sm rounded-lg border border-acero-300 bg-acero-50 px-3 py-2 text-sm text-acero-900 placeholder:text-acero-400 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500"
        placeholder="Buscar por proyecto o cliente"
        value={buscar}
        onChange={(e) => setBuscar(e.target.value)}
        aria-label="Buscar proyectos"
      />

      <div className="mt-4 overflow-x-auto rounded-xl border border-acero-200 bg-superficie" data-testid="tabla-consultas">
        {cargando ? (
          <p className="p-6 text-sm text-acero-500">Cargando proyectos…</p>
        ) : errorCarga ? (
          <p className="p-6 text-sm text-red-600">{errorCarga}</p>
        ) : visibles.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-acero-700">
              {sinCotizar.length === 0 ? "Todavía no hay proyectos sin cotizar" : "Ningún proyecto coincide con la búsqueda"}
            </p>
            {sinCotizar.length === 0 && (
              <p className="mt-1 text-sm text-acero-500">Créalo desde Generar layout solar.</p>
            )}
          </div>
        ) : (
          <table className="w-full min-w-[40rem] text-sm">
            <thead className="bg-acero-50 text-left text-xs uppercase tracking-wide text-acero-500">
              <tr>
                <th className="px-4 py-3 font-medium">Proyecto</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 font-medium">Última modificación</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-acero-200">
              {visibles.map((p) => {
                const paso = pasoParaRetomar(p);
                return (
                  <tr key={p.id} className="hover:bg-acero-100/40">
                    <td className="px-4 py-3">
                      <p className="font-medium text-acero-800">{p.nombre}</p>
                      {p.ubicacion && <p className="text-xs text-acero-500">{p.ubicacion}</p>}
                    </td>
                    <td className="px-4 py-3 text-acero-600">{p.cliente.nombre}</td>
                    <td className="px-4 py-3">
                      <EstadoProyectoBadge estado={p.estado} />
                    </td>
                    <td className="px-4 py-3 text-xs text-acero-500">{fechaHora(p.updated_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {p.tiene_boceto ? (
                        puedeBoceto && (
                          <Link
                            to={rutaConfirmacionBoceto(p.id)}
                            className="text-sm font-medium text-solar-700 hover:underline"
                          >
                            Abrir confirmación del boceto
                          </Link>
                        )
                      ) : (
                        puedeEditar && (
                          <Link to={rutaPaso(p.id, paso)} className="text-sm font-medium text-solar-700 hover:underline">
                            {etiquetaRetomar(p, paso)}
                          </Link>
                        )
                      )}
                      {(puedeEditar || puedeBoceto) && (
                        <button
                          type="button"
                          onClick={() => setPorEliminar(p)}
                          disabled={eliminando === p.id}
                          aria-label={`Eliminar el proyecto ${p.nombre}`}
                          className="ml-4 text-sm font-medium text-red-600 hover:underline disabled:opacity-50"
                        >
                          {eliminando === p.id ? "Eliminando…" : "Eliminar"}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {porEliminar && (
        <DialogoConfirmar
          titulo={`¿Eliminar ${porEliminar.nombre}?`}
          mensaje="Se borra el proyecto con su terreno, su layout y su boceto. No se puede deshacer."
          confirmar="Eliminar proyecto"
          onConfirmar={() => void unaVez(`eliminar-${porEliminar.id}`, () => eliminar(porEliminar))}
          onCancelar={() => setPorEliminar(null)}
        />
      )}
    </div>
  );
}

const POR_PAGINA = 20;

function estadoDesdeUrl(valor: string | null): FiltroEstado {
  if (valor === "cancelada") return valor;
  return valor && (Object.values(EstadoCotizacion) as string[]).includes(valor) ? (valor as EstadoCotizacion) : "";
}

function CotizacionesHistorial() {
  const [parametros, setParametros] = useSearchParams();

  const [resultados, setResultados] = useState<CotizacionResumen[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPaginas, setTotalPaginas] = useState(1);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // El valor inicial sale de la URL: así no se pierden los filtros al
  // volver del detalle con el botón atrás, ni al recargar la página.
  const [buscar, setBuscar] = useState(() => parametros.get("buscar") ?? "");
  const [buscarDebounced, setBuscarDebounced] = useState(buscar);
  const [estado, setEstado] = useState<FiltroEstado>(() => estadoDesdeUrl(parametros.get("estado")));
  // Sin ningún filtro en la URL, la última semana (revisión del 16 de diciembre).
  // "Ver todas" deja ?todas=1 para que al volver o recargar no se imponga otra vez.
  const [todas, setTodas] = useState(() => parametros.get("todas") === "1");
  const [desde, setDesde] = useState(() =>
    parametros.toString() === "" ? haceDiasISO(DIAS_POR_DEFECTO) : (parametros.get("desde") ?? ""),
  );
  const [hasta, setHasta] = useState(() => parametros.get("hasta") ?? "");
  const [pagina, setPagina] = useState(() => Math.max(1, Number(parametros.get("pagina")) || 1));

  // Solo el texto libre espera a que el usuario deje de escribir.
  useEffect(() => {
    const temporizador = setTimeout(() => setBuscarDebounced(buscar), 300);
    return () => clearTimeout(temporizador);
  }, [buscar]);

  // Refleja los filtros vigentes en la URL (?desde=...&estado=...).
  useEffect(() => {
    const nuevos: Record<string, string> = {};
    if (todas && !desde && !hasta) nuevos.todas = "1";
    if (buscarDebounced) nuevos.buscar = buscarDebounced;
    if (estado) nuevos.estado = estado;
    if (desde) nuevos.desde = desde;
    if (hasta) nuevos.hasta = hasta;
    if (pagina > 1) nuevos.pagina = String(pagina);
    setParametros(nuevos, { replace: true });
  }, [buscarDebounced, estado, desde, hasta, pagina, todas, setParametros]);

  // Estado, rango de fechas y paginación consultan de inmediato.
  useEffect(() => {
    let cancelado = false;
    Promise.resolve().then(() => {
      if (cancelado) return;
      setCargando(true);
    });
    listarCotizaciones({ buscar: buscarDebounced, estado, desde, hasta, pagina, porPagina: POR_PAGINA })
      .then((respuesta) => {
        if (cancelado) return;
        setResultados(respuesta.resultados);
        setTotal(respuesta.total);
        setTotalPaginas(respuesta.total_paginas);
        setError(null);
      })
      .catch((e) => {
        if (!cancelado) setError(mensajeDeError(e, "No se pudieron cargar las cotizaciones"));
      })
      .finally(() => {
        if (!cancelado) setCargando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [buscarDebounced, estado, desde, hasta, pagina]);

  // Cualquier cambio de filtro vuelve a la primera página
  function cambiarBuscar(valor: string) {
    setPagina(1);
    setBuscar(valor);
  }
  function cambiarEstado(valor: FiltroEstado) {
    setPagina(1);
    setEstado(valor);
  }
  function cambiarDesde(valor: string) {
    setPagina(1);
    setDesde(valor);
  }
  function cambiarHasta(valor: string) {
    setPagina(1);
    setHasta(valor);
  }

  const hayFiltros = buscar.trim() !== "" || estado !== "" || desde !== "" || hasta !== "";
  const ultimaSemana = desde === haceDiasISO(DIAS_POR_DEFECTO) && !hasta;

  return (
    <div>
      <p className="text-sm text-acero-500">
        {ultimaSemana ? "Cotizaciones emitidas en la última semana" : "Cotizaciones emitidas"}, de la más reciente a la más antigua.
        {ultimaSemana && (
          <button
            type="button"
            onClick={() => {
              setTodas(true);
              cambiarDesde("");
            }}
            className="ml-2 font-medium text-solar-700 hover:underline"
          >
            Ver todas
          </button>
        )}
      </p>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          <span className="mb-1 block text-acero-600">Cliente o proforma</span>
          <input
            type="search"
            className="w-56 rounded-lg border border-acero-300 bg-acero-50 px-3 py-2 text-sm text-acero-900 placeholder:text-acero-400 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500"
            placeholder="Cliente o proforma"
            value={buscar}
            onChange={(e) => cambiarBuscar(e.target.value)}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-acero-600">Estado</span>
          <select
            className="rounded-lg border border-acero-300 bg-acero-50 px-3 py-2 text-sm text-acero-900 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500"
            value={estado}
            onChange={(e) => cambiarEstado(e.target.value as FiltroEstado)}
          >
            <option value="">Todos</option>
            {Object.values(EstadoCotizacion).map((e) => (
              <option key={e} value={e}>
                {ETIQUETAS_ESTADO_COTIZACION[e]}
              </option>
            ))}
            <option value="cancelada">Cancelada</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-acero-600">Desde</span>
          <input
            type="date"
            className="rounded-lg border border-acero-300 bg-acero-50 px-3 py-2 text-sm text-acero-900 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500"
            value={desde}
            max={hasta || undefined}
            onChange={(e) => cambiarDesde(e.target.value)}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-acero-600">Hasta</span>
          <input
            type="date"
            className="rounded-lg border border-acero-300 bg-acero-50 px-3 py-2 text-sm text-acero-900 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500"
            value={hasta}
            min={desde || undefined}
            onChange={(e) => cambiarHasta(e.target.value)}
          />
        </label>
        {hayFiltros && (
          <button
            type="button"
            onClick={() => {
              setPagina(1);
              setTodas(true);
              setBuscar("");
              setEstado("");
              setDesde("");
              setHasta("");
            }}
            className="text-sm text-acero-500 hover:text-acero-700"
          >
            Limpiar filtros
          </button>
        )}
      </div>

      <div className="mt-4 overflow-x-auto rounded-xl border border-acero-200 bg-superficie" data-testid="tabla-consultas">
        {cargando && resultados.length === 0 ? (
          <p className="p-6 text-sm text-acero-500">Cargando cotizaciones…</p>
        ) : error ? (
          <p className="p-6 text-sm text-red-600">{error}</p>
        ) : resultados.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-acero-700">
              {hayFiltros ? "Ninguna cotización coincide con los filtros" : "Todavía no hay cotizaciones emitidas"}
            </p>
          </div>
        ) : (
          <table className={["w-full min-w-[48rem] text-sm", cargando ? "opacity-60" : ""].join(" ")}>
            <thead className="bg-acero-50 text-left text-xs uppercase tracking-wide text-acero-500">
              <tr>
                <th className="px-4 py-3 font-medium">Proforma</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Proyecto</th>
                <th className="px-4 py-3 font-medium">Estado</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 font-medium">Emitida</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-acero-200">
              {resultados.map((c) => (
                <tr key={c.id} className="hover:bg-acero-100/40">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-acero-500">{c.numero_proforma ?? "—"}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-acero-800">{c.cliente_nombre}</p>
                  </td>
                  <td className="px-4 py-3 text-acero-600">{c.proyecto_nombre ?? "—"}</td>
                  <td className="px-4 py-3">
                    <EstadoCotizacionBadge estado={c.estado} cancelada={Boolean(c.cancelada_at)} />
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-acero-800">
                    {formatoMoneda(c.total)}
                  </td>
                  <td className="px-4 py-3 text-xs text-acero-500">{fechaHora(c.created_at)}</td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/cotizaciones/${c.id}`}
                      state={{ volverA: `/consultas/cotizaciones?${parametros.toString()}` }}
                      className="whitespace-nowrap text-sm font-medium text-solar-700 hover:underline"
                    >
                      Ver detalle
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {total > 0 && (
        <div className="mt-3 flex items-center justify-between text-sm text-acero-500">
          <span>
            {total} cotización{total === 1 ? "" : "es"}
          </span>
          {totalPaginas > 1 && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={pagina <= 1}
                onClick={() => setPagina((p) => p - 1)}
                className="rounded-md border border-acero-300 px-2.5 py-1 text-acero-700 hover:bg-acero-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Anterior
              </button>
              <span>
                Página {pagina} de {totalPaginas}
              </span>
              <button
                type="button"
                disabled={pagina >= totalPaginas}
                onClick={() => setPagina((p) => p + 1)}
                className="rounded-md border border-acero-300 px-2.5 py-1 text-acero-700 hover:bg-acero-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
