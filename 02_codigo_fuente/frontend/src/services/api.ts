/**
 * Cliente HTTP central.
 *
 * Toda llamada a la API pasa por aquí. Los interceptores resuelven en un
 * solo lugar dos cosas que si no habría que repetir en cada petición:
 *   1. adjuntar el token JWT
 *   2. reaccionar cuando el token expira
 */

import axios, { AxiosError } from "axios";

import type { ErrorApi } from "@/types/api";

const CLAVE_TOKEN = "solarquote_token";

// Mismo texto que DETALLE_CAMBIO_PENDIENTE en backend/app/core/dependencies.py
export const DETALLE_CAMBIO_PENDIENTE = "Debes cambiar tu contraseña temporal antes de continuar";

export const api = axios.create({
  // En desarrollo el proxy de Vite reenvía /api al backend.
  // En producción se define con VITE_API_URL.
  baseURL: import.meta.env.VITE_API_URL ?? "",
  headers: { "Content-Type": "application/json" },
  timeout: 30_000,
});

// Almacenamiento del token
// Nota de seguridad: localStorage es vulnerable a XSS. La alternativa
// más segura son cookies httpOnly, pero requiere que el backend las
// emita y manejar CSRF. Para el alcance de este proyecto se documenta
// la decisión y se mitiga evitando renderizar HTML sin sanitizar.

export function guardarToken(token: string): void {
  localStorage.setItem(CLAVE_TOKEN, token);
}

export function obtenerToken(): string | null {
  return localStorage.getItem(CLAVE_TOKEN);
}

export function borrarToken(): void {
  localStorage.removeItem(CLAVE_TOKEN);
}

// Interceptor de petición: adjunta el JWT
api.interceptors.request.use((config) => {
  const token = obtenerToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

/** El texto de un Blob con FileReader, que también existe en navegadores viejos y en las pruebas. */
function leerTexto(blob: Blob): Promise<string> {
  return new Promise((resolver, fallar) => {
    const lector = new FileReader();
    lector.onload = () => resolver(String(lector.result));
    lector.onerror = () => fallar(lector.error);
    lector.readAsText(blob);
  });
}

// Interceptor de respuesta: maneja token expirado
api.interceptors.response.use(
  (respuesta) => respuesta,
  async (error: AxiosError<ErrorApi>) => {
    // Las descargas piden un Blob, así que un error del backend llega con su
    // JSON adentro de un Blob y mensajeDeError no lo leía (revisión del #216)
    const datos: unknown = error.response?.data;
    if (error.response && datos instanceof Blob && datos.type.includes("json")) {
      try {
        error.response.data = JSON.parse(await leerTexto(datos)) as ErrorApi;
      } catch {
        // Si no es JSON válido queda como vino y se muestra el mensaje por defecto
      }
    }

    const esNoAutorizado = error.response?.status === 401;
    const esIntentoDeLogin = error.config?.url?.includes("/auth/login");

    // Un 401 fuera del login significa token vencido o inválido:
    // se limpia la sesión y se manda al usuario a iniciar de nuevo.
    // En el login, el 401 es "credenciales incorrectas" y lo maneja
    // la pantalla, no este interceptor.
    if (esNoAutorizado && !esIntentoDeLogin) {
      borrarToken();
      if (window.location.pathname !== "/login") {
        window.location.href = "/login?expirado=1";
      }
    }

    // El administrador restableció la contraseña mientras había una sesión
    // abierta: se lleva al usuario a elegir una nueva.
    const debeCambiarPassword =
      error.response?.status === 403 && error.response.data?.detail === DETALLE_CAMBIO_PENDIENTE;
    if (debeCambiarPassword && window.location.pathname !== "/cambiar-password") {
      window.location.href = "/cambiar-password";
    }

    return Promise.reject(error);
  },
);

/**
 * Traduce un error de axios a un mensaje legible en español.
 * FastAPI devuelve `detail` como string (errores de negocio) o como
 * arreglo (errores de validación de Pydantic).
 */
export function mensajeDeError(error: unknown, porDefecto = "Ocurrió un error inesperado"): string {
  if (!axios.isAxiosError(error)) {
    return porDefecto;
  }

  const err = error as AxiosError<ErrorApi>;

  if (!err.response) {
    return "No se pudo conectar con el servidor. Revisa tu conexión a internet e inténtalo de nuevo.";
  }

  const detalle = err.response.data?.detail;

  if (typeof detalle === "string") {
    return detalle;
  }

  if (Array.isArray(detalle) && detalle.length > 0) {
    return detalle.map(traducirErrorValidacion).join(". ");
  }

  return porDefecto;
}

/** "potencia_wp" → "Potencia Wp": legible, sin inventar un diccionario de campos. */
function etiquetaDeCampo(segmento: string): string {
  return segmento
    .split("_")
    .map((palabra) => palabra.charAt(0).toUpperCase() + palabra.slice(1))
    .join(" ");
}

/**
 * El manejador global de 422 del backend (app/core/errores.py) ya entrega
 * el mensaje en español, pero solo los `ValueError` que escribimos
 * nosotros (`type: "value_error"`) mencionan el campo en el propio texto;
 * las plantillas de las restricciones de Pydantic (`greater_than`,
 * `missing`, etc.) no, así que ahí se antepone el campo usando el `loc`.
 *
 * Es la misma idea que `erroresDeCampo`, pero en una sola línea para las
 * pantallas que todavía no muestran el error junto a cada campo.
 */
function traducirErrorValidacion(error: { msg: string; loc: (string | number)[]; type: string }): string {
  if (error.type === "value_error") {
    return error.msg;
  }

  const campo = error.loc
    .filter((parte) => parte !== "body")
    // Los índices de lista (inversores.0, .1, ...) son internos y empiezan
    // en 0; para quien lee el mensaje, el primer inversor es el 1.
    .map((parte) => (typeof parte === "number" ? parte + 1 : etiquetaDeCampo(parte)))
    .join(" › ");
  return campo ? `${campo}: ${error.msg}` : error.msg;
}

/**
 * Errores de validación (422) por campo, para ponerlos junto al campo
 * correspondiente en vez de en un mensaje general.
 *
 * La clave es el `loc` del backend sin el "body" inicial, con los
 * niveles unidos por ".": `potencia_wp`, `panel.vmp_v`,
 * `inversores.0.vmin_v`. Cada pantalla traduce esas claves a los nombres
 * de su propio formulario (ver `InversoresPage`/`PanelesPage`).
 *
 * Devuelve `{}` si el error no es una respuesta 422 con ese formato,
 * por ejemplo, un 409 de negocio, que se muestra con `mensajeDeError`.
 */
export function erroresDeCampo(error: unknown): Record<string, string> {
  if (!axios.isAxiosError(error)) {
    return {};
  }

  const detalle = (error as AxiosError<ErrorApi>).response?.data?.detail;
  if (!Array.isArray(detalle)) {
    return {};
  }

  const errores: Record<string, string> = {};
  for (const item of detalle) {
    const campo = item.loc.filter((parte) => parte !== "body").join(".");
    if (campo) {
      errores[campo] = item.msg;
    }
  }
  return errores;
}
