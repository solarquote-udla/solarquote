/**
 * Dashboard: hasta dos acciones según el perfil, la tira de indicadores
 * (RF-13) y los proyectos recientes en tabla para retomarlos. El resto de
 * opciones está en el menú lateral.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { rutaPaso } from "@/components/asistente";
import { EstadoProyectoBadge } from "@/components/EstadoProyectoBadge";
import { TableroIndicadores } from "@/components/TableroIndicadores";
import { useAuth } from "@/hooks/useAuth";
import { listarProyectos } from "@/services/proyectos";
import { EstadoProyecto, Permiso, type Proyecto } from "@/types/api";
import { rutaConfirmacionBoceto } from "@/utils/bocetos";
import { fechaHora } from "@/utils/fechas";
import { etiquetaRetomar, pasoParaRetomar } from "@/utils/proyectos";

interface Accion {
  ruta: string;
  titulo: string;
  permisos: Permiso[];
}

/** Las dos primeras que el perfil permita: el gerente ve las de cálculo y producción las de validación. */
const ACCIONES: Accion[] = [
  { ruta: "/generar", titulo: "Nuevo proyecto", permisos: [Permiso.GENERAR_LAYOUT] },
  { ruta: "/bocetos", titulo: "Cargar boceto", permisos: [Permiso.CARGAR_BOCETO] },
  { ruta: "/validacion/despacho", titulo: "Despacho en planta", permisos: [Permiso.DESPACHO] },
  { ruta: "/validacion/recepcion", titulo: "Recepción en terreno", permisos: [Permiso.RECEPCION] },
];

const MAX_ACCIONES = 2;

const RECIENTES = 6;

function ProyectosRecientes() {
  const { tienePermiso } = useAuth();
  const [proyectos, setProyectos] = useState<Proyecto[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelado = false;
    listarProyectos()
      .then((lista) => {
        if (cancelado) return;
        const ordenados = [...lista].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
        setProyectos(ordenados.slice(0, RECIENTES));
      })
      .catch(() => {
        if (!cancelado) setError(true);
      });
    return () => {
      cancelado = true;
    };
  }, []);

  const puedeEditar = tienePermiso(Permiso.GENERAR_LAYOUT);
  const puedeBoceto = tienePermiso(Permiso.CARGAR_BOCETO);
  const puedeCotizacion = tienePermiso(Permiso.HISTORIAL, Permiso.GENERAR_LAYOUT);

  /** A dónde lleva el nombre del proyecto, o null si este usuario no puede abrirlo. */
  function destino(p: Proyecto): { ruta: string; accion: string } | null {
    if (p.estado === EstadoProyecto.COTIZADO && p.cotizacion_id !== null) {
      return puedeCotizacion ? { ruta: `/cotizaciones/${p.cotizacion_id}`, accion: "Ver cotización" } : null;
    }
    if (p.tiene_boceto) return puedeBoceto ? { ruta: rutaConfirmacionBoceto(p.id), accion: "Abrir boceto" } : null;
    const paso = pasoParaRetomar(p);
    return puedeEditar ? { ruta: rutaPaso(p.id, paso), accion: etiquetaRetomar(p, paso) } : null;
  }

  const celda = "px-3 py-1.5";

  return (
    <section className="mt-5" aria-label="Proyectos recientes">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-acero-800">Proyectos recientes</h2>
        <Link to="/historial" className="text-xs font-medium text-solar-700 hover:underline">
          Ver todos
        </Link>
      </div>
      {error ? (
        <p className="mt-2 text-sm text-red-600">No se pudieron cargar los proyectos.</p>
      ) : proyectos === null ? (
        <p className="mt-2 text-sm text-acero-500">Cargando proyectos…</p>
      ) : proyectos.length === 0 ? (
        <p className="mt-2 text-sm text-acero-500">Todavía no hay proyectos. Empieza con Nuevo proyecto.</p>
      ) : (
        <div className="relative mt-2 overflow-x-auto rounded-md border border-acero-200 bg-superficie">
          {/* relative: el "Acción" oculto es absoluto y sin esto se sale del scroll de la tabla y corre la página a la derecha en el celular */}
          <table className="w-full text-left text-sm">
            <thead className="border-b border-acero-200 text-xs text-acero-500">
              <tr>
                <th className={`${celda} font-medium`}>Proforma</th>
                <th className={`${celda} font-medium`}>Proyecto</th>
                <th className={`${celda} font-medium`}>Cliente</th>
                <th className={`${celda} font-medium`}>Ubicación</th>
                <th className={`${celda} font-medium`}>Estado</th>
                <th className={`${celda} font-medium`}>Actualizado</th>
                <th className={celda}>
                  <span className="sr-only">Acción</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-acero-100">
              {proyectos.map((p) => {
                const ir = destino(p);
                return (
                  <tr key={p.id} className="hover:bg-acero-100/50">
                    <td className={`${celda} whitespace-nowrap font-mono text-xs text-acero-600`}>{p.numero_proforma ?? ""}</td>
                    <td className={`${celda} font-medium text-acero-900`}>
                      {ir ? (
                        <Link to={ir.ruta} className="hover:text-solar-700 hover:underline">
                          {p.nombre}
                        </Link>
                      ) : (
                        <span>{p.nombre}</span>
                      )}
                    </td>
                    <td className={`${celda} text-acero-700`}>{p.cliente.nombre}</td>
                    <td className={`${celda} text-acero-600`}>{p.ubicacion ?? ""}</td>
                    <td className={`${celda} whitespace-nowrap`}>
                      <EstadoProyectoBadge estado={p.estado} cancelado={p.cancelado} />
                    </td>
                    <td className={`${celda} whitespace-nowrap text-acero-600`}>{fechaHora(p.updated_at)}</td>
                    <td className={`${celda} whitespace-nowrap text-right`}>
                      {ir && (
                        <Link to={ir.ruta} className="text-xs font-medium text-solar-700 hover:underline">
                          {ir.accion}
                        </Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function InicioPage() {
  const { tienePermiso } = useAuth();
  const acciones = ACCIONES.filter((a) => tienePermiso(...a.permisos)).slice(0, MAX_ACCIONES);
  const veProyectos = tienePermiso(Permiso.GENERAR_LAYOUT, Permiso.CARGAR_BOCETO, Permiso.HISTORIAL);

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-acero-200 pb-3">
        <h1 className="text-lg font-semibold text-acero-900">Dashboard</h1>
        {acciones.length > 0 && (
          <nav aria-label="Acciones" className="flex gap-2">
            {acciones.map((a, i) => (
              <Link
                key={a.ruta}
                to={a.ruta}
                className={
                  i === 0
                    ? "rounded-md bg-solar-500 px-3 py-1.5 text-sm font-semibold text-acero-50 transition hover:bg-solar-600"
                    : "rounded-md border border-acero-300 px-3 py-1.5 text-sm text-acero-700 transition hover:bg-acero-100"
                }
              >
                {a.titulo}
              </Link>
            ))}
          </nav>
        )}
      </div>

      <TableroIndicadores>{veProyectos && <ProyectosRecientes />}</TableroIndicadores>
    </div>
  );
}
