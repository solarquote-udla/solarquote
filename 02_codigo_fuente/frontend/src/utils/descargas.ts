/**
 * Guardar en el dispositivo un archivo que ya se pidió al backend.
 *
 * La dirección local se libera después y no enseguida: en Safari del
 * iPhone, liberarla justo después del clic corta la descarga ("WebKitBlobResource
 * error"). Revisión de Esteban del #216.
 */
const ESPERA_LIBERAR_MS = 60_000;

export function guardarArchivo(blob: Blob, nombre: string): void {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  setTimeout(() => URL.revokeObjectURL(url), ESPERA_LIBERAR_MS);
}
