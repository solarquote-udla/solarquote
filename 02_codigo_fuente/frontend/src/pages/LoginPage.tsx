import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAuth } from "@/hooks/useAuth";
import { mensajeDeError } from "@/services/api";

// Contacto que muestra el prototipo para problemas de acceso
const CONTACTO_ADMINISTRADOR = "Santiago";

const claseCampo =
  "w-full rounded-lg border border-acero-300 bg-acero-50 px-3 py-2 text-sm text-acero-900 placeholder:text-acero-400 outline-none transition focus:border-solar-500 focus:ring-2 focus:ring-solar-200";

interface EstadoUbicacion {
  destino?: string;
}

export function LoginPage() {
  const { autenticado, iniciarSesion } = useAuth();
  const navegar = useNavigate();
  const ubicacion = useLocation();
  const [parametros] = useSearchParams();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ayudaPassword, setAyudaPassword] = useState(false);
  // Un doble Enter con la contraseña equivocada contaría dos intentos para el bloqueo
  const unaVez = useAccionUnica();

  const sesionExpirada = parametros.get("expirado") === "1";
  const cerradaPorInactividad = parametros.get("inactividad") === "1";
  const destino = (ubicacion.state as EstadoUbicacion | null)?.destino ?? "/";

  // desdeLogin: si el destino no es para este perfil, la ruta protegida lleva al inicio
  if (autenticado) {
    return <Navigate to={destino} state={{ desdeLogin: true }} replace />;
  }

  async function manejarEnvio(evento: FormEvent) {
    evento.preventDefault();
    setError(null);
    setEnviando(true);

    try {
      await iniciarSesion(email, password);
      void navegar(destino, { replace: true, state: { desdeLogin: true } });
    } catch (err) {
      setError(mensajeDeError(err, "No se pudo iniciar sesión"));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-acero-50 px-6 py-12">
      <div className="w-full max-w-md">
        <div className="w-full max-w-md">
          <h1 className="text-3xl font-bold tracking-tight text-acero-900">
            Solar<span className="text-solar-500">Quote</span>
          </h1>
          <p className="mt-2 text-sm text-acero-500">Gestión y cotización de estructuras fotovoltaicas</p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void unaVez("entrar", () => manejarEnvio(e));
            }}
            className="mt-8 rounded-xl border border-acero-200 bg-superficie p-8"
          >
            <h2 className="text-lg font-semibold text-acero-900">Iniciar sesión</h2>
            <p className="mt-1 mb-6 text-sm text-acero-500">Acceso según el perfil asignado</p>

            {sesionExpirada && !error && (
              <div className="mb-4 rounded-lg border border-solar-200 bg-solar-50 px-4 py-3 text-sm text-solar-800">
                Tu sesión expiró. Vuelve a iniciar sesión.
              </div>
            )}
            {cerradaPorInactividad && !error && (
              <div className="mb-4 rounded-lg border border-solar-200 bg-solar-50 px-4 py-3 text-sm text-solar-800">
                Cerramos tu sesión tras 30 minutos sin actividad. Vuelve a iniciar sesión.
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            <div className="mb-4">
              <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-acero-700">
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
                placeholder="usuario@hextructure.com"
                className={claseCampo}
              />
            </div>

            <div className="mb-2">
              <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-acero-700">
                Contraseña
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className={claseCampo}
              />
            </div>

            <div className="mb-6 text-right">
              <button
                type="button"
                onClick={() => setAyudaPassword((v) => !v)}
                className="text-xs font-medium text-solar-700 hover:underline"
                aria-expanded={ayudaPassword}
              >
                ¿Olvidaste tu contraseña?
              </button>
              {ayudaPassword && (
                <p className="mt-2 rounded-lg border border-acero-200 bg-acero-100 px-3 py-2 text-left text-xs text-acero-600">
                  Pide al administrador que la restablezca desde Configuración, Seguridad, Usuarios. Recibirás una
                  contraseña temporal y la cambiarás al ingresar.
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={enviando}
              className="w-full rounded-lg bg-solar-500 px-4 py-2.5 text-sm font-semibold text-acero-50 transition hover:bg-solar-600 focus:ring-2 focus:ring-solar-300 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {enviando ? "Ingresando…" : "Ingresar"}
            </button>

            <p className="mt-6 border-t border-acero-200 pt-4 text-xs text-acero-500">
              Tu acceso depende del perfil asignado por el administrador. Contacta a {CONTACTO_ADMINISTRADOR} si no
              puedes ingresar.
            </p>
          </form>

          <p className="mt-6 text-center text-xs text-acero-400">HEXtructure S.A.S. · Proyecto Capstone UDLA</p>
        </div>
      </div>
    </div>
  );
}
