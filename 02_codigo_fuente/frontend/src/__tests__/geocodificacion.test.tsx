/**
 * Buscador de direcciones del Paso 1 (revisión del 16 de diciembre):
 * "Fernández Salvador, Quito" llevaba al Carchi.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { buscarDireccion, ESPERA_ENTRE_CONSULTAS_MS, separarDireccion } from "@/services/geocodificacion";

const lugar = (nombre: string, address: Record<string, string>, lat = "0", lon = "0") => ({ display_name: nombre, lat, lon, address });

const QUITO = lugar("Calle Fernández Salvador, La Mariscal, Quito, Pichincha, Ecuador", { road: "Calle Fernández Salvador", city: "Quito", state: "Pichincha" }, "-0.19", "-78.49");
const CARCHI = lugar("Fernández Salvador, Tulcán, Carchi, Ecuador", { road: "Fernández Salvador", city: "Tulcán", state: "Carchi" }, "0.81", "-77.71");

/** fetch falso: devuelve en orden las respuestas dadas y guarda las URL pedidas */
function fetchFalso(...respuestas: unknown[][]) {
  const pedidas: URL[] = [];
  const espia = vi.fn(async (url: string) => {
    pedidas.push(new URL(url));
    return new Response(JSON.stringify(respuestas.shift() ?? []), { status: 200 });
  });
  vi.stubGlobal("fetch", espia);
  return pedidas;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("separarDireccion", () => {
  it.each([
    ["Fernández Salvador, Quito", { calle: "Fernández Salvador", ciudad: "Quito" }],
    ["Av. Amazonas N34-120, Quito, Pichincha", { calle: "Av. Amazonas N34-120", ciudad: "Quito" }],
    [" Bolívar ,  Ibarra ", { calle: "Bolívar", ciudad: "Ibarra" }],
    ["Ibarra", null],
    ["Quito,", null],
  ])("%j", (texto, esperado) => {
    expect(separarDireccion(texto)).toEqual(esperado);
  });
});

describe("buscarDireccion", () => {
  it("con calle y ciudad busca por campos, en Ecuador, y la ciudad escrita va primero", async () => {
    const pedidas = fetchFalso([CARCHI, QUITO]);
    const resultados = await buscarDireccion("Fernández Salvador, Quito");
    expect(pedidas).toHaveLength(1);
    expect(pedidas[0].searchParams.get("street")).toBe("Fernández Salvador");
    expect(pedidas[0].searchParams.get("city")).toBe("Quito");
    expect(pedidas[0].searchParams.get("countrycodes")).toBe("ec");
    expect(pedidas[0].searchParams.get("q")).toBeNull();
    // Nombre corto (la calle) y aparte el barrio, la ciudad y la provincia
    expect(resultados).toEqual([
      { nombre: "Calle Fernández Salvador", detalle: "Quito, Pichincha", latitud: -0.19, longitud: -78.49 },
      { nombre: "Fernández Salvador", detalle: "Tulcán, Carchi", latitud: 0.81, longitud: -77.71 },
    ]);
  });

  it("si la búsqueda por campos no encuentra nada, hace la libre un segundo después y también ordena por la ciudad", async () => {
    vi.useFakeTimers();
    const pedidas = fetchFalso([], [CARCHI, QUITO]);
    const busqueda = buscarDireccion("Fernandez Salvador, quito");
    await vi.advanceTimersByTimeAsync(ESPERA_ENTRE_CONSULTAS_MS - 1);
    // Nominatim pide como máximo una por segundo: todavía no sale la segunda
    expect(pedidas).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    const resultados = await busqueda;
    vi.useRealTimers();
    expect(pedidas).toHaveLength(2);
    expect(pedidas[1].searchParams.get("q")).toBe("Fernandez Salvador, quito");
    // Sin tildes ni mayúsculas también reconoce la ciudad
    expect(resultados[0].detalle).toBe("Quito, Pichincha");
  });

  it("sin coma hace solo la búsqueda libre, como antes", async () => {
    const pedidas = fetchFalso([lugar("Ibarra, Imbabura, Ecuador", { city: "Ibarra", state: "Imbabura" })]);
    const resultados = await buscarDireccion("Ibarra");
    expect(pedidas).toHaveLength(1);
    expect(pedidas[0].searchParams.get("q")).toBe("Ibarra");
    expect(resultados).toHaveLength(1);
  });

  it("la ciudad también se reconoce como provincia o en el nombre completo", async () => {
    const enImbabura = lugar("Bolívar, Ibarra, Imbabura, Ecuador", { state: "Imbabura" });
    const sinDetalle = { display_name: "Bolívar, Otavalo, Imbabura, Ecuador", lat: "0", lon: "0" };
    const otro = lugar("Bolívar, Portoviejo, Manabí, Ecuador", { city: "Portoviejo", state: "Manabí" });
    fetchFalso([otro, sinDetalle, enImbabura]);
    const resultados = await buscarDireccion("Bolívar, Imbabura");
    expect(resultados.map((r) => r.detalle)).toEqual(["Otavalo, Imbabura", "Imbabura", "Portoviejo, Manabí"]);
  });

  it("si el buscador falla, avisa con un error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    await expect(buscarDireccion("Fernández Salvador, Quito")).rejects.toThrow("503");
  });

  it("el detalle lleva barrio, ciudad y provincia sin repetir, y el número de casa va con la calle", async () => {
    fetchFalso([
      lugar("x", { road: "Av. Amazonas", house_number: "N34-120", suburb: "La Carolina", city: "Quito", state: "Pichincha", postcode: "170135" }),
      { display_name: "Parque El Ejido, Quito, Pichincha, 170143, Ecuador", lat: "0", lon: "0" },
    ]);
    const [calle, parque] = await buscarDireccion("Amazonas");
    expect(calle).toMatchObject({ nombre: "Av. Amazonas N34-120", detalle: "La Carolina, Quito, Pichincha" });
    // Sin detalle: se toma del nombre completo, sin el país ni el código postal
    expect(parque).toMatchObject({ nombre: "Parque El Ejido", detalle: "Quito, Pichincha" });
  });
});
