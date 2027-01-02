/**
 * Inversores dibujados en su pasillo (Paso 3): en las plantas armadas van
 * uno detrás de otro en el pasillo ancho entre columnas (22 de diciembre).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { VistaLayout } from "@/components/VistaLayout";
import type { Punto } from "@/types/api";
import { inversoresEnPasillos } from "@/utils/pasillosInversores";

// Bloque de 9 × 12 m con su esquina suroeste en (x, y), en el orden SE, NE, NO, SO
const bloque = (x: number, y: number, inversor: number) => ({
  vertices: [[x + 9, y], [x + 9, y + 12], [x, y + 12], [x, y]] as Punto[],
  inversor,
});

// Cuatro columnas de dos bloques: pasillos de 1 m y uno de 3 m entre la segunda y la tercera
const PLANTA = [0, 10, 22, 32].flatMap((x, columna) => [bloque(x, 0, columna < 2 ? 0 : 1), bloque(x, 13, columna < 2 ? 0 : 1)]);

const girar = ([x, y]: Punto, grados: number): Punto => {
  const t = (grados * Math.PI) / 180;
  return [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)];
};

describe("inversoresEnPasillos", () => {
  it("pone los inversores uno detrás de otro en el pasillo ancho, en la mitad del pasillo", () => {
    const cajas = inversoresEnPasillos(PLANTA, 1);
    expect(cajas.map((c) => c.inversor)).toEqual([0, 1]);
    // El pasillo va de x = 19 a 22: su mitad es 20,5; a lo largo, en un cuarto y tres cuartos de 25 m
    expect(cajas[0].centro[0]).toBeCloseTo(20.5);
    expect(cajas.map((c) => c.centro[1])).toEqual([6.25, 18.75]);
  });

  it("sigue el giro de los bloques", () => {
    const girada = PLANTA.map((b) => ({ ...b, vertices: b.vertices.map((p) => girar(p, 30)) }));
    const cajas = inversoresEnPasillos(girada, 1);
    const esperado = girar([20.5, 6.25], 30);
    expect(cajas[0].centro[0]).toBeCloseTo(esperado[0]);
    expect(cajas[0].centro[1]).toBeCloseTo(esperado[1]);
  });

  it("mover uno no hace saltar al otro del mismo pasillo (revisión del #229)", () => {
    const antes = inversoresEnPasillos(PLANTA, 1);
    const despues = inversoresEnPasillos(PLANTA, 1, { fijos: [{ inversor: 0, centro: [40, 40] }] });
    expect(despues[0].centro).toEqual([40, 40]);
    // El Inversor 2 sigue donde estaba, en tres cuartos del pasillo, no en el centro
    expect(despues[1].centro[0]).toBeCloseTo(antes[1].centro[0]);
    expect(despues[1].centro[1]).toBeCloseTo(antes[1].centro[1]);
  });

  it("sin pasillo de inversores no dibuja ninguno", () => {
    const sinPasillo = [0, 10, 20, 30].flatMap((x) => [bloque(x, 0, 0)]);
    expect(inversoresEnPasillos(sinPasillo, 1)).toEqual([]);
  });
});

describe("VistaLayout con inversores", () => {
  afterEach(cleanup);

  const props = {
    terreno: [[-5, -5], [50, -5], [50, 30], [-5, 30]] as Punto[],
    caminos: [],
    orientacionNorte: 0,
    inversores: [
      { numero: 1, bloques: 4, paneles: 192 },
      { numero: 2, bloques: 4, paneles: 192 },
    ],
    bloques: PLANTA.map((b, i) => ({ ...b, clave: i, tipo: "A", paneles_largo: 4, paneles_ancho: 12, en_proporcion: true })),
  };

  it("con la separación de columnas dibuja cada inversor en su pasillo, con su número", () => {
    render(<VistaLayout {...props} separacionColumnas={1} />);
    const cajas = screen.getAllByTestId("inversor-en-pasillo");
    expect(cajas.map((c) => c.querySelector("title")?.textContent)).toEqual(["Inversor 1", "Inversor 2"]);
    expect(screen.getByText("Inversor")).toBeTruthy();
  });

  it("sin pasillo de inversores en el layout no dibuja cajas", () => {
    render(<VistaLayout {...props} />);
    expect(screen.queryAllByTestId("inversor-en-pasillo")).toHaveLength(0);
  });
});
