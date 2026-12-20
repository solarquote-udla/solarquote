import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { useAccionUnica } from "@/hooks/useAccionUnica";
import { useAuth } from "@/hooks/useAuth";
import { mensajeDeError } from "@/services/api";

const CONTACTO_ADMINISTRADOR = "Santiago";

const claseCampo =
  "w-full rounded-md border border-acero-300 bg-superficie px-3 py-2 text-sm text-acero-900 placeholder:text-acero-400 outline-none transition focus:border-solar-500 focus:ring-2 focus:ring-solar-200";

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
    <div className="flex min-h-screen bg-acero-50">
      <aside
        className="relative hidden w-1/2 flex-col justify-between overflow-hidden bg-[#0b1322] p-10 lg:flex"
        style={{
          backgroundImage:
            "linear-gradient(rgba(148,163,184,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.1) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
        }}
      >
        <p className="text-lg font-bold tracking-tight text-slate-100">
          Solar<span className="text-solar-500">Quote</span>
        </p>

        <svg
          aria-hidden="true"
          viewBox="0 0 400 220"
          className="mx-auto w-full max-w-md text-slate-400/70"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.25"
        >
          {[0, 1, 2, 3].map((fila) => (
            <g key={fila} transform={`translate(${20 + fila * 12} ${20 + fila * 50})`}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((col) => (
                <rect key={col} x={col * 42} y={0} width={38} height={28} />
              ))}
              <line x1={0} y1={36} x2={334} y2={36} />
            </g>
          ))}
        </svg>

        <div>
          <p className="text-sm font-medium text-slate-200">Estructuras fotovoltaicas de montaje sobre suelo</p>
          <p className="mt-1 text-xs text-slate-400">Layout, cotización y control de materiales</p>
        </div>
      </aside>

      <main className="flex w-full flex-col justify-between px-6 py-10 lg:w-1/2 lg:px-16">
        <p className="text-lg font-bold tracking-tight text-acero-900 lg:invisible">
          Solar<span className="text-solar-500">Quote</span>
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void unaVez("entrar", () => manejarEnvio(e));
          }}
          className="mx-auto w-full max-w-sm"
        >
          <h1 className="text-xl font-semibold text-acero-900">Iniciar sesión</h1>
          <p className="mt-1 mb-6 text-sm text-acero-500">Entra con tu correo de HEXtructure.</p>

          {sesionExpirada && !error && (
            <div className="mb-4 rounded-md border border-solar-200 bg-solar-50 px-3 py-2 text-sm text-solar-800">
              Tu sesión expiró. Vuelve a iniciar sesión.
            </div>
          )}
          {cerradaPorInactividad && !error && (
            <div className="mb-4 rounded-md border border-solar-200 bg-solar-50 px-3 py-2 text-sm text-solar-800">
              Cerramos tu sesión tras 30 minutos sin actividad. Vuelve a iniciar sesión.
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <div className="mb-4">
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
              placeholder="usuario@hextructure.com"
              className={claseCampo}
            />
          </div>

          <div className="mb-2">
            <label htmlFor="password" className="mb-1 block text-sm font-medium text-acero-700">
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
              <p className="mt-2 border-l-2 border-acero-300 pl-3 text-left text-xs text-acero-600">
                Pide a {CONTACTO_ADMINISTRADOR} que la restablezca desde Seguridad, Usuarios. Te llega una contraseña
                temporal y la cambias al entrar.
              </p>
            )}
          </div>

          <button
            type="submit"
            disabled={enviando}
            className="w-full rounded-md bg-solar-500 px-4 py-2 text-sm font-semibold text-acero-50 transition hover:bg-solar-600 focus:ring-2 focus:ring-solar-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {enviando ? "Ingresando…" : "Ingresar"}
          </button>
        </form>

        <p className="text-center text-xs text-acero-400">SolarQuote · Uso interno de HEXtructure Solar S.A.S.</p>
      </main>
    </div>
  );
}
