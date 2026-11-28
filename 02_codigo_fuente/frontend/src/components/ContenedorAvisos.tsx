/**
 * Dibuja los avisos emergentes en la esquina superior derecha (en pantallas
 * chicas, arriba a lo ancho). Va una sola vez, en la raíz de la app.
 */
import { cerrarAviso, useListaAvisos, type TipoAviso } from "@/hooks/useAvisos";

const ESTILO: Record<TipoAviso, string> = {
  error: "border-red-500 bg-red-50 text-red-800",
  exito: "border-green-500 bg-green-50 text-green-800",
  aviso: "border-amber-500 bg-amber-50 text-amber-900",
};

const TITULO: Record<TipoAviso, string> = { error: "No se pudo completar", exito: "Listo", aviso: "Ten en cuenta" };

export function ContenedorAvisos() {
  const avisos = useListaAvisos();
  if (avisos.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-4 top-4 z-[1100] flex flex-col items-end gap-2 sm:left-auto sm:w-96">
      {avisos.map((a) => (
        <div
          key={a.id}
          role={a.tipo === "error" ? "alert" : "status"}
          data-tipo={a.tipo}
          className={`pointer-events-auto flex w-full items-start gap-3 rounded-lg border-l-4 px-4 py-3 text-sm shadow-lg ${ESTILO[a.tipo]}`}
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold">{TITULO[a.tipo]}</p>
            <p className="mt-0.5 break-words">{a.texto}</p>
          </div>
          <button
            type="button"
            onClick={() => cerrarAviso(a.id)}
            className="-mr-1 shrink-0 rounded px-1.5 text-lg leading-none opacity-60 hover:opacity-100"
            aria-label="Cerrar aviso"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}
