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
 *
 * En el celular la barra lateral se esconde y se abre con el botón
 * "Menú" del encabezado (RNF-05: despacho y recepción se usan desde el
 * celular). Antes ocupaba más de la mitad de la pantalla.
 */

import { useEffect, useRef, useState } from "react";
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
  // Solo en el celular: en pantallas medianas la barra está siempre a la vista
  const [menuAbierto, setMenuAbierto] = useState(false);
  const cerrarMenu = () => setMenuAbierto(false);

  // Al abrir el menú el foco pasa a su primer enlace, y al cerrarlo vuelve al botón Menú
  const botonMenu = useRef<HTMLButtonElement>(null);
  const navegacion = useRef<HTMLElement>(null);
  const estabaAbierto = useRef(false);
  useEffect(() => {
    if (menuAbierto) navegacion.current?.querySelector<HTMLElement>("a, button")?.focus();
    else if (estabaAbierto.current) botonMenu.current?.focus();
    estabaAbierto.current = menuAbierto;
  }, [menuAbierto]);

  useEffect(() => {
    if (!menuAbierto) return;
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuAbierto(false);
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [menuAbierto]);

  return (
    <div className="flex h-screen bg-acero-50 print:block print:h-auto">
      {menuAbierto && (
        <div className="fixed inset-0 z-40 bg-acero-900/50 md:hidden print:hidden" aria-hidden="true" onClick={cerrarMenu} />
      )}

      {/* Barra lateral: fija en pantallas medianas, desplegable en el celular */}
      <aside
        id="menu-lateral"
        className={[
          "fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r border-acero-200 bg-superficie",
          "md:static md:z-auto md:w-56 md:translate-x-0 print:hidden",
          // Cerrado en el celular queda invisible para que Tab no llegue a sus enlaces
          // Al abrir se hace visible enseguida (si la visibilidad se anima, Chrome no deja enfocar el primer enlace);
          // al cerrar se anima para que se vea deslizarse antes de esconderse
          menuAbierto ? "translate-x-0 transition-[translate]" : "-translate-x-full max-md:invisible transition-[translate,visibility]",
        ].join(" ")}
      >
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-acero-200 px-4">
          <span className="text-base font-bold tracking-tight text-acero-900">
            Solar<span className="text-solar-500">Quote</span>
          </span>
          <button
            type="button"
            onClick={cerrarMenu}
            aria-label="Cerrar menú"
            className="flex h-8 w-8 items-center justify-center rounded-md text-acero-600 hover:bg-acero-100 md:hidden"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-4 w-4">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>

        <nav ref={navegacion} className="flex-1 overflow-y-auto py-3" aria-label="Menú principal">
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
                      onClick={cerrarMenu}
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
          {/* En el celular el encabezado no tiene lugar para estos dos */}
          <div className="mb-2 md:hidden">
            <p className="text-sm text-acero-800">{usuario?.nombre}</p>
            <p className="text-xs text-acero-500">{usuario?.perfil.nombre}</p>
            <Link to="/cambiar-password" onClick={cerrarMenu} className="mt-1 inline-block text-sm text-solar-700 hover:underline">
              Cambiar contraseña
            </Link>
          </div>
          <p className="text-xs text-acero-400">HEXtructure Solar S.A.S.</p>
        </div>
      </aside>

      {/* Contenido */}
      {/* Con el menú abierto en el celular, lo de atrás no recibe el foco */}
      <div className="flex flex-1 flex-col overflow-hidden print:overflow-visible" inert={menuAbierto}>
        <header className="flex h-12 shrink-0 items-center justify-end gap-3 border-b border-acero-200 bg-superficie px-3 md:px-6 print:hidden">
          <button
            type="button"
            ref={botonMenu}
            onClick={() => setMenuAbierto(true)}
            aria-label="Abrir menú"
            aria-expanded={menuAbierto}
            aria-controls="menu-lateral"
            className="mr-auto flex items-center gap-2 rounded-md px-2 py-1 text-sm text-acero-700 hover:bg-acero-100 md:hidden"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="h-5 w-5">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            Menú
          </button>
          <p className="mr-2 hidden text-sm text-acero-800 md:block">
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
            className="hidden rounded-md px-2.5 py-1 text-sm text-acero-600 transition hover:bg-acero-100 md:inline-block"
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

        {/* relative: los textos solo para lector de pantalla (sr-only) son absolutos; sin un ancestro posicionado
            se ubicaban respecto de la página y la alargaban, y se podía bajar a un espacio en blanco */}
        <main className="relative flex-1 overflow-y-auto px-3 py-4 md:px-6 md:py-5 print:overflow-visible print:p-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
