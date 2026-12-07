/**
 * Confirmación en el centro de la pantalla, con fondo oscuro, en vez de la
 * ventana del navegador (revisión del 5 de diciembre). Escape o "Cancelar"
 * cierran sin hacer nada.
 */
import { useEffect, useRef } from "react";

interface Props {
  titulo: string;
  mensaje: string;
  confirmar: string;
  onConfirmar: () => void;
  onCancelar: () => void;
}

export function DialogoConfirmar({ titulo, mensaje, confirmar, onConfirmar, onCancelar }: Props) {
  const cancelar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelar.current?.focus();
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancelar();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [onCancelar]);

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-acero-900/50 p-4" onClick={onCancelar}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialogo-titulo"
        aria-describedby="dialogo-mensaje"
        className="w-full max-w-sm rounded-xl border border-acero-200 bg-superficie p-5 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="dialogo-titulo" className="text-base font-semibold text-acero-900">
          {titulo}
        </h2>
        <p id="dialogo-mensaje" className="mt-2 text-sm text-acero-600">
          {mensaje}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelar}
            type="button"
            onClick={onCancelar}
            className="rounded-lg border border-acero-300 px-4 py-2 text-sm text-acero-700 hover:bg-acero-100"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={onConfirmar}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
          >
            {confirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
