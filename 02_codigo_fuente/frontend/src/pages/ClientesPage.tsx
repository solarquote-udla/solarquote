/**
 * Administración de clientes instaladores (RF-12).
 *
 * Listado con búsqueda, alta, edición, baja lógica y reactivación. La
 * búsqueda la resuelve el backend (`?buscar=`), para que coincida con lo
 * que verían otros módulos que consulten la misma API.
 */

import { useEffect, useState } from "react";

import { FormularioCliente } from "@/components/FormularioCliente";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useCambiosSinGuardar } from "@/hooks/useCambiosSinGuardar";
import { mensajeDeError } from "@/services/api";
import { buscarClientes, darDeBajaCliente, reactivarCliente } from "@/services/clientes";
import { ETIQUETAS_TIPO_IDENTIFICACION, type Cliente } from "@/types/api";

/** Espera a que el usuario deje de escribir antes de consultar. */
const ESPERA_BUSQUEDA_MS = 300;

/** null = cerrado; "nuevo" = alta; un cliente = edición */
type Edicion = null | "nuevo" | Cliente;

export function ClientesPage() {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [buscar, setBuscar] = useState("");
  const [incluirInactivos, setIncluirInactivos] = useState(false);
  const [recarga, setRecarga] = useState(0);

  const [edicion, setEdicion] = useState<Edicion>(null);
  const [confirmandoBaja, setConfirmandoBaja] = useState<number | null>(null);
  const [procesando, setProcesando] = useState<number | null>(null);
  const unaVez = useAccionUnica();
  const [formularioSucio, setFormularioSucio] = useState(false);
  useCambiosSinGuardar(edicion !== null && formularioSucio);

  /** Abrir otro cliente reemplaza el formulario: si tenía datos sin guardar, se pregunta. */
  function abrirEdicion(nueva: Cliente) {
    if (
      edicion !== null &&
      formularioSucio &&
      !window.confirm("El formulario tiene datos sin guardar. ¿Descartarlos y editar otro cliente?")
    ) {
      return;
    }
    setAviso(null);
    setEdicion(nueva);
  }

  useEffect(() => {
    let cancelado = false;
    const temporizador = setTimeout(() => {
      setCargando(true);
      buscarClientes({ buscar, incluirInactivos })
        .then((lista) => {
          if (!cancelado) {
            setClientes(lista);
            setError(null);
          }
        })
        .catch((e) => {
          if (!cancelado) setError(mensajeDeError(e, "No se pudieron cargar los clientes"));
        })
        .finally(() => {
          if (!cancelado) setCargando(false);
        });
    }, ESPERA_BUSQUEDA_MS);

    return () => {
      cancelado = true;
      clearTimeout(temporizador);
    };
  }, [buscar, incluirInactivos, recarga]);

  function alGuardar(cliente: Cliente) {
    const eraNuevo = edicion === "nuevo";
    setEdicion(null);
    setAviso(eraNuevo ? `Cliente ${cliente.nombre} registrado.` : `Cambios guardados en ${cliente.nombre}.`);
    setRecarga((n) => n + 1);
  }

  async function darDeBaja(cliente: Cliente) {
    setProcesando(cliente.id);
    setError(null);
    try {
      await darDeBajaCliente(cliente.id);
      setConfirmandoBaja(null);
      setAviso(`${cliente.nombre} fue dado de baja.`);
      setRecarga((n) => n + 1);
    } catch (e) {
      // Por ejemplo, tiene cotizaciones sin proyecto: el backend dice cuántas (409)
      setConfirmandoBaja(null);
      setError(mensajeDeError(e, "No se pudo dar de baja al cliente"));
    } finally {
      setProcesando(null);
    }
  }

  async function reactivar(cliente: Cliente) {
    setProcesando(cliente.id);
    setError(null);
    try {
      await reactivarCliente(cliente.id);
      setAviso(`${cliente.nombre} está activo otra vez.`);
      setRecarga((n) => n + 1);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo reactivar al cliente"));
    } finally {
      setProcesando(null);
    }
  }

  return (
    <div className="w-full">
      <nav className="text-xs text-acero-500">
        <span>Configuración</span>
        <span className="mx-1.5">/</span>
        <span className="text-acero-700">Clientes</span>
      </nav>

      <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold text-acero-900">Clientes</h1>
          <p className="mt-1 text-sm text-acero-500">Instaladores a los que HEXtructure cotiza</p>
        </div>
        {edicion === null && (
          <button
            type="button"
            onClick={() => {
              setAviso(null);
              setEdicion("nuevo");
            }}
            className="control-tactil w-full rounded-md bg-solar-500 px-4 text-sm font-semibold texto-sobre-solar transition-colors duration-150 hover:bg-solar-600 sm:w-auto"
          >
            Nuevo cliente
          </button>
        )}
      </div>

      {(error || aviso) && (
        <div
          className={[
            "mt-4 flex items-start gap-2 rounded-md border-l-4 px-3 py-2.5 text-sm",
            error ? "border-red-600 bg-red-50 text-red-700" : "border-green-800 bg-green-50 text-green-800",
          ].join(" ")}
        >
          <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2">
            {error ? (
              <>
                <circle cx="10" cy="10" r="8" />
                <path d="M10 6v5M10 14h.01" strokeLinecap="round" />
              </>
            ) : (
              <path d="M4 10.5 8 14l8-8" strokeLinecap="round" strokeLinejoin="round" />
            )}
          </svg>
          <span>{error ?? aviso}</span>
        </div>
      )}

      {edicion !== null && (
        <div className="mt-4">
          <FormularioCliente
            // La clave reinicia el formulario al cambiar de cliente
            key={edicion === "nuevo" ? "nuevo" : edicion.id}
            cliente={edicion === "nuevo" ? null : edicion}
            onGuardado={alGuardar}
            onCancelar={() => setEdicion(null)}
            onCambiosSinGuardar={setFormularioSucio}
          />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <input
          type="search"
          className="control-tactil texto-control w-full rounded-md border border-acero-400 bg-superficie px-3 text-acero-900 placeholder:text-acero-500 focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500 claro:border-acero-500 sm:max-w-sm"
          placeholder="Buscar por nombre o identificación"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          aria-label="Buscar clientes"
        />
        <label className="control-tactil flex items-center gap-2 text-sm text-acero-600">
          <input
            type="checkbox"
            checked={incluirInactivos}
            onChange={(e) => setIncluirInactivos(e.target.checked)}
            className="h-5 w-5 accent-solar-500 sm:h-4 sm:w-4"
          />
          Mostrar dados de baja
        </label>
      </div>

      <div className="mt-4 overflow-x-auto rounded-md border border-acero-200 bg-superficie">
        {cargando && clientes.length === 0 ? (
          <p className="p-4 text-sm text-acero-500">Cargando clientes…</p>
        ) : clientes.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-acero-700">
              {buscar.trim() ? "Ningún cliente coincide con la búsqueda" : "Todavía no hay clientes"}
            </p>
            {!buscar.trim() && (
              <p className="mt-1 text-sm text-acero-500">Registra el primero para poder crearle proyectos.</p>
            )}
          </div>
        ) : (
          <table className={["w-full min-w-[44rem] text-base sm:text-sm", cargando ? "opacity-50" : ""].join(" ")}>
            <thead className="bg-acero-100 text-left text-xs uppercase tracking-wide text-acero-600">
              <tr>
                <th className="sticky left-0 border-r border-acero-200 bg-acero-100 px-3 py-2.5 font-medium sm:border-r-0">Cliente</th>
                <th className="px-3 py-2.5 font-medium">Identificación</th>
                <th className="px-3 py-2.5 font-medium">Contacto</th>
                <th className="px-3 py-2.5 text-right font-medium">Proyectos</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-acero-100">
              {clientes.map((c) => (
                <tr key={c.id} className={c.activo ? "group hover:bg-acero-50" : "group bg-acero-50 text-acero-500"}>
                  <td className={["sticky left-0 min-w-40 border-r border-acero-200 px-3 py-2 group-hover:bg-acero-50 sm:border-r-0", c.activo ? "bg-superficie" : "bg-acero-50"].join(" ")}>
                    <p className={["font-medium", c.activo ? "text-acero-800" : ""].join(" ")}>
                      {c.nombre}
                      {!c.activo && (
                        <span className="ml-2 rounded-sm bg-acero-200 px-2 py-0.5 text-xs font-medium text-acero-600">
                          De baja
                        </span>
                      )}
                    </p>
                  </td>
                  <td className="px-3 py-2">
                    <span className="text-xs text-acero-500">{ETIQUETAS_TIPO_IDENTIFICACION[c.tipo_identificacion]}</span>
                    <p className="font-mono text-xs tabular-nums">{c.identificacion}</p>
                  </td>
                  <td className="px-3 py-2 text-xs tabular-nums">
                    {c.email && <p>{c.email}</p>}
                    {c.telefono && <p>{c.telefono}</p>}
                    {!c.email && !c.telefono && <span className="text-acero-500">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">{c.total_proyectos}</td>
                  <td className="px-3 py-2 text-right">
                    {confirmandoBaja === c.id ? (
                      <div className="ml-auto max-w-xs text-left">
                        {/* Con trabajo no se da de baja: se queda por su historial (revisión del 16 de diciembre) */}
                        <p className="text-xs text-acero-700">
                          {c.total_proyectos > 0
                            ? `No se puede dar de baja: tiene ${c.total_proyectos === 1 ? "1 proyecto" : `${c.total_proyectos} proyectos`}. Se queda en la lista para no perder su historial.`
                            : "No podrás crearle proyectos nuevos hasta reactivarlo."}
                        </p>
                        <div className="mt-2 flex justify-end gap-2">
                          <button type="button" onClick={() => setConfirmandoBaja(null)} className="control-tactil rounded-md border border-acero-400 px-3 text-xs text-acero-700 hover:bg-acero-100 claro:border-acero-500">
                            {c.total_proyectos > 0 ? "Entendido" : "Cancelar"}
                          </button>
                          {c.total_proyectos === 0 && (
                            <button
                              type="button"
                              disabled={procesando === c.id}
                              onClick={() => void unaVez(`baja-${c.id}`, () => darDeBaja(c))}
                              className="control-tactil rounded-md bg-red-600 px-3 text-xs font-semibold text-acero-50 hover:bg-red-700 disabled:opacity-50 claro:text-white"
                            >
                              Dar de baja
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end gap-2 sm:gap-1">
                        {c.activo ? (
                          <>
                            <button
                              type="button"
                              onClick={() => abrirEdicion(c)}
                              className="control-tactil px-2 font-medium text-solar-700 hover:underline"
                            >
                              Editar
                            </button>
                            <button type="button" onClick={() => setConfirmandoBaja(c.id)} className="control-tactil whitespace-nowrap px-2 text-acero-600 hover:text-red-700">
                              Dar de baja
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={procesando === c.id}
                            onClick={() => void unaVez(`reactivar-${c.id}`, () => reactivar(c))}
                            className="control-tactil px-2 font-medium text-solar-700 hover:underline disabled:opacity-50"
                          >
                            Reactivar
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
