/**
 * "¿Olvidaste tu contraseña?" (RF-11): pide el correo y el backend envía un
 * enlace a /restablecer-password. La respuesta es la misma esté o no
 * registrado el correo, para no delatar quién tiene cuenta.
 */

import { useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";

import { MarcoAcceso } from "@/components/MarcoAcceso";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { mensajeDeError } from "@/services/api";
import { pedirEnlacePassword } from "@/services/auth";

export function OlvidePasswordPage() {
  const ubicacion = useLocation();
  // El correo que ya se escribió en el login
  const [email, setEmail] = useState((ubicacion.state as { email?: string } | null)?.email ?? "");
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const unaVez = useAccionUnica();

  async function manejarEnvio() {
    setError(null);
    setEnviando(true);
    try {
      setMensaje(await pedirEnlacePassword(email));
    } catch (err) {
      setError(mensajeDeError(err, "No se pudo pedir el enlace"));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <MarcoAcceso>
      {mensaje ? (
        <div role="status">
          <h1 className="text-xl font-semibold text-acero-900">Revisa tu correo</h1>
          <p className="mt-2 text-sm text-acero-700">{mensaje}</p>
          <p className="mt-2 text-sm text-acero-500">Si no lo ves en unos minutos, busca en la carpeta de spam.</p>
          <button
            type="button"
            onClick={() => setMensaje(null)}
            className="mt-6 text-sm font-medium text-solar-700 hover:underline"
          >
            Probar con otro correo
          </button>
        </div>
      ) : (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void unaVez("pedir", manejarEnvio);
          }}
        >
          <h1 className="text-xl font-semibold text-acero-900">¿Olvidaste tu contraseña?</h1>
          <p className="mt-1 mb-6 text-sm text-acero-500">
            Escribe el correo con el que entras y te enviamos un enlace para crear una nueva.
          </p>

          {error && (
            <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <label htmlFor="email" className="mb-1 block text-sm font-medium text-acero-700">
            Correo
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            autoFocus
            className="mb-6 w-full rounded-md border border-acero-300 bg-superficie px-3 py-2 text-sm text-acero-900 outline-none transition focus:border-solar-500 focus:ring-2 focus:ring-solar-200"
          />

          <button
            type="submit"
            disabled={enviando}
            className="w-full rounded-md bg-solar-500 px-4 py-2 text-sm font-semibold text-acero-50 transition hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {enviando ? "Enviando…" : "Enviar enlace"}
          </button>
        </form>
      )}

      <p className="mt-4 text-center text-sm">
        <Link to="/login" className="text-acero-500 hover:underline">
          Volver a iniciar sesión
        </Link>
      </p>
    </MarcoAcceso>
  );
}
