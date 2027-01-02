/**
 * Contraseña nueva desde el enlace del correo (RF-11). El token viene
 * después de "#" (/restablecer-password#token): esa parte no viaja al
 * servidor que entrega la página. Al guardar se cierran las sesiones
 * abiertas y se entra con la contraseña nueva.
 */

import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { MarcoAcceso } from "@/components/MarcoAcceso";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAuth } from "@/hooks/useAuth";
import { mensajeDeError } from "@/services/api";
import { restablecerPassword } from "@/services/auth";
import { problemaDePassword } from "@/utils/password";

const claseCampo =
  "mt-1.5 w-full rounded-md border border-acero-300 bg-superficie px-3 py-2 text-sm outline-none transition focus:border-solar-500 focus:ring-2 focus:ring-solar-200";

export function RestablecerPasswordPage() {
  const token = useLocation().hash.slice(1);
  const navegar = useNavigate();
  const { cerrarSesion } = useAuth();

  const [nueva, setNueva] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // El segundo envío fallaría con "ya se usó" aunque el primero funcionó
  const unaVez = useAccionUnica();

  const problema = nueva ? problemaDePassword(nueva) : null;
  const noCoinciden = confirmacion.length > 0 && confirmacion !== nueva;

  async function manejarEnvio() {
    const motivo = problemaDePassword(nueva) ?? (nueva !== confirmacion ? "Las contraseñas no coinciden" : null);
    setError(motivo);
    if (motivo) return;

    setEnviando(true);
    try {
      await restablecerPassword(token, nueva);
      cerrarSesion();
      void navegar("/login?restablecida=1", { replace: true });
    } catch (err) {
      setError(mensajeDeError(err, "No se pudo guardar la contraseña"));
    } finally {
      setEnviando(false);
    }
  }

  if (!token) {
    return (
      <MarcoAcceso>
        <h1 className="text-xl font-semibold text-acero-900">El enlace está incompleto</h1>
        <p className="mt-2 text-sm text-acero-700">Ábrelo otra vez desde el correo o pide uno nuevo.</p>
        <p className="mt-6 text-sm">
          <Link to="/olvide-password" className="font-medium text-solar-700 hover:underline">
            Pedir otro enlace
          </Link>
        </p>
      </MarcoAcceso>
    );
  }

  return (
    <MarcoAcceso>
      <form
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          void unaVez("restablecer", manejarEnvio);
        }}
      >
        <h1 className="text-xl font-semibold text-acero-900">Crea tu contraseña nueva</h1>
        <p className="mt-1 mb-6 text-sm text-acero-500">Al guardarla se cierran tus sesiones abiertas.</p>

        {error && (
          <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <label className="mb-4 block text-sm font-medium text-acero-700">
          Nueva contraseña
          <input
            type="password"
            value={nueva}
            onChange={(e) => setNueva(e.target.value)}
            required
            autoComplete="new-password"
            autoFocus
            className={claseCampo}
          />
          <span className={`mt-1 block text-xs font-normal ${problema ? "text-red-600" : "text-acero-500"}`}>
            {problema ?? "Mínimo 8 caracteres, con letras y números"}
          </span>
        </label>

        <label className="mb-6 block text-sm font-medium text-acero-700">
          Repite la nueva contraseña
          <input
            type="password"
            value={confirmacion}
            onChange={(e) => setConfirmacion(e.target.value)}
            required
            autoComplete="new-password"
            className={claseCampo}
          />
          {noCoinciden && (
            <span className="mt-1 block text-xs font-normal text-red-600">Las contraseñas no coinciden</span>
          )}
        </label>

        <button
          type="submit"
          disabled={enviando}
          className="w-full rounded-md bg-solar-500 px-4 py-2 text-sm font-semibold text-acero-50 transition hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {enviando ? "Guardando…" : "Guardar contraseña"}
        </button>
      </form>

      <p className="mt-4 text-center text-sm">
        <Link to="/olvide-password" className="text-acero-500 hover:underline">
          Pedir otro enlace
        </Link>
      </p>
    </MarcoAcceso>
  );
}
