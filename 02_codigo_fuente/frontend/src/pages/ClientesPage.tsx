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
        <span>Parametrización</span>
        <span className="mx-1.5">/</span>
        <span className="text-acero-700">Clientes</span>
      </nav>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <div>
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
            className="rounded-md bg-solar-500 px-3 py-1.5 text-sm font-semibold text-acero-50 transition hover:bg-solar-600"
          >
            Nuevo cliente
          </button>
        )}
      </div>

      {(error || aviso) && (
        <div
          className={[
            "mt-4 rounded-md border px-3 py-2 text-sm",
            error ? "border-red-200 bg-red-50 text-red-700" : "border-green-200 bg-green-50 text-green-800",
          ].join(" ")}
        >
          {error ?? aviso}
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

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <input
          type="search"
          className="w-full max-w-sm rounded-md border border-acero-300 px-3 py-2 text-sm focus:border-solar-500 focus:outline-none focus:ring-1 focus:ring-solar-500"
          placeholder="Buscar por nombre o identificación"
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          aria-label="Buscar clientes"
        />
        <label className="flex items-center gap-2 text-sm text-acero-600">
          <input
            type="checkbox"
            checked={incluirInactivos}
            onChange={(e) => setIncluirInactivos(e.target.checked)}
            className="h-4 w-4 accent-solar-500"
          />
          Mostrar dados de baja
        </label>
      </div>

      <div className="mt-4 overflow-hidden rounded-md border border-acero-200 bg-superficie">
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
          <table className={["w-full text-sm", cargando ? "opacity-60" : ""].join(" ")}>
            <thead className="bg-acero-50 text-left text-xs uppercase tracking-wide text-acero-500">
              <tr>
                <th className="px-3 py-2 font-medium">Cliente</th>
                <th className="px-3 py-2 font-medium">Identificación</th>
                <th className="px-3 py-2 font-medium">Contacto</th>
                <th className="px-3 py-2 text-right font-medium">Proyectos</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-acero-100">
              {clientes.map((c) => (
                <tr key={c.id} className={c.activo ? "hover:bg-acero-50" : "bg-acero-50/60 text-acero-400"}>
                  <td className="px-3 py-2">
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
                    <span className="text-xs text-acero-400">{ETIQUETAS_TIPO_IDENTIFICACION[c.tipo_identificacion]}</span>
                    <p className="font-mono text-xs">{c.identificacion}</p>
                  </td>
                  <td className="px-3 py-2 text-xs">
                    {c.email && <p>{c.email}</p>}
                    {c.telefono && <p>{c.telefono}</p>}
                    {!c.email && !c.telefono && <span className="text-acero-400">—</span>}
                  </td>
                  <td className="px-3 py-2 text-right font-medium">{c.total_proyectos}</td>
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
                          <button type="button" onClick={() => setConfirmandoBaja(null)} className="rounded-md border border-acero-300 px-2.5 py-1 text-xs text-acero-700 hover:bg-acero-100">
                            {c.total_proyectos > 0 ? "Entendido" : "Cancelar"}
                          </button>
                          {c.total_proyectos === 0 && (
                            <button
                              type="button"
                              disabled={procesando === c.id}
                              onClick={() => void unaVez(`baja-${c.id}`, () => darDeBaja(c))}
                              className="rounded-md bg-red-500 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-400 disabled:opacity-50"
                            >
                              Dar de baja
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="flex justify-end gap-3 text-sm">
                        {c.activo ? (
                          <>
                            <button
                              type="button"
                              onClick={() => abrirEdicion(c)}
                              className="font-medium text-solar-700 hover:underline"
                            >
                              Editar
                            </button>
                            <button type="button" onClick={() => setConfirmandoBaja(c.id)} className="text-acero-500 hover:text-red-600">
                              Dar de baja
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            disabled={procesando === c.id}
                            onClick={() => void unaVez(`reactivar-${c.id}`, () => reactivar(c))}
                            className="font-medium text-solar-700 hover:underline disabled:opacity-50"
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
