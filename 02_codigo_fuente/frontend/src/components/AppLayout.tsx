/**
 * Shell de la aplicación: barra lateral + encabezado + área de contenido.
 *
 * El menú (components/menu.ts) sigue la estructura del prototipo y se
 * filtra por los permisos del perfil: cada usuario ve solo las opciones
 * que su perfil permite (RF-11).
 *
 * La barra lateral queda fija y compacta: con todas las opciones entra en
 * una pantalla de 768 px de alto sin desplazarse (revisión del 16 de
 * noviembre). Solo el contenido se desplaza.
 */

import { Link, NavLink, Outlet } from "react-router-dom";

import { menuVisible } from "@/components/menu";
import { useAuth } from "@/hooks/useAuth";
import { hayCambiosPendientes } from "@/hooks/useCambiosSinGuardar";
import { useTema } from "@/hooks/useTema";

export function AppLayout() {
  const { usuario, cerrarSesion, tienePermiso } = useAuth();
  const { tema, alternarTema } = useTema();
  const alternarTemaEtiqueta = tema === "oscuro" ? "Cambiar a modo claro" : "Cambiar a modo oscuro";

  const grupos = menuVisible(tienePermiso);

  return (
    <div className="flex h-screen bg-acero-50 print:block print:h-auto">
      {/* Barra lateral */}
      <aside className="flex w-56 shrink-0 flex-col border-r border-acero-200 bg-superficie print:hidden">
        <div className="flex h-12 shrink-0 items-center border-b border-acero-200 px-4">
          <span className="text-base font-bold tracking-tight text-acero-900">
            Solar<span className="text-solar-500">Quote</span>
          </span>
        </div>

        <nav className="flex-1 overflow-y-auto py-3" aria-label="Menú principal">
          {grupos.map((grupo) => (
            <div key={grupo.titulo ?? "inicio"} className="mb-3">
              {grupo.titulo && (
                <p className="px-4 pb-1 text-[11px] font-semibold tracking-wider text-acero-400">
                  {grupo.titulo}
                </p>
              )}
              {grupo.secciones.map((seccion, i) => (
                <div key={seccion.titulo ?? i}>
                  {seccion.titulo && (
                    <p className="px-4 pt-1 text-xs font-medium text-acero-500">{seccion.titulo}</p>
                  )}
                  {seccion.opciones.map((opcion) => (
                    <NavLink
                      key={opcion.ruta}
                      to={opcion.ruta}
                      end={opcion.ruta === "/"}
                      className={({ isActive }) =>
                        [
                          "block border-l-2 py-1 text-sm transition",
                          seccion.titulo ? "pl-7 pr-4" : "px-4",
                          isActive
                            ? "border-solar-500 bg-acero-100 font-medium text-acero-900"
                            : "border-transparent text-acero-600 hover:bg-acero-100 hover:text-acero-800",
                        ].join(" ")
                      }
                    >
                      {opcion.etiqueta}
                    </NavLink>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </nav>

        <div className="shrink-0 border-t border-acero-200 px-4 py-2">
          <p className="text-xs text-acero-400">HEXtructure Solar S.A.S.</p>
        </div>
      </aside>

      {/* Contenido */}
      <div className="flex flex-1 flex-col overflow-hidden print:overflow-visible">
        <header className="flex h-12 shrink-0 items-center justify-end gap-3 border-b border-acero-200 bg-superficie px-6 print:hidden">
          <p className="mr-2 text-sm text-acero-800">
            {usuario?.nombre}
            <span className="ml-2 text-xs text-acero-500">{usuario?.perfil.nombre}</span>
          </p>

          <button
            type="button"
            onClick={alternarTema}
            aria-label={alternarTemaEtiqueta}
            title={alternarTemaEtiqueta}
            className="flex h-8 w-8 items-center justify-center rounded-md text-acero-600 transition hover:bg-acero-100"
          >
            {tema === "oscuro" ? (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            )}
          </button>

          <Link
            to="/cambiar-password"
            className="rounded-md px-2.5 py-1 text-sm text-acero-600 transition hover:bg-acero-100"
          >
            Cambiar contraseña
          </Link>

          <button
            type="button"
            onClick={() => {
              // Cerrar sesión desmonta la pantalla sin pasar por el router: se pregunta aquí
              if (hayCambiosPendientes() && !window.confirm("Hay cambios sin guardar. Si cierras sesión se pierden. ¿Salir de todas formas?")) return;
              cerrarSesion();
            }}
            className="rounded-md border border-acero-300 px-2.5 py-1 text-sm text-acero-600 transition hover:bg-acero-100"
          >
            Salir
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-6 py-5 print:overflow-visible print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
