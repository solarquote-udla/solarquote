/**
 * guardarArchivo: en Safari del iPhone, liberar la dirección del archivo
 * justo después del clic corta la descarga (revisión de Esteban del #216).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { guardarArchivo } from "@/utils/descargas";

const originales = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };

afterEach(() => {
  Object.assign(URL, originales);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("guardarArchivo", () => {
  it("descarga con el nombre pedido y libera la dirección recién un minuto después", () => {
    vi.useFakeTimers();
    const liberar = vi.fn();
    Object.assign(URL, { createObjectURL: vi.fn(() => "blob:archivo"), revokeObjectURL: liberar });
    const clic = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe("Recepción CT-024-2026.pdf");
      expect(this.href).toBe("blob:archivo");
      expect(this.isConnected).toBe(true);
    });

    guardarArchivo(new Blob(["%PDF"]), "Recepción CT-024-2026.pdf");

    expect(clic).toHaveBeenCalledOnce();
    expect(document.querySelector("a[download]")).toBeNull();
    expect(liberar).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(liberar).toHaveBeenCalledWith("blob:archivo");
  });
});
