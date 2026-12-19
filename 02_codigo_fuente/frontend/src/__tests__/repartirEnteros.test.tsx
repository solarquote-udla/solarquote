/**
 * Paneles por inversor en el Paso 2: la suma tiene que dar los paneles del
 * proyecto (revisión con Anita del 16 de diciembre, sin el "~").
 */
import { describe, expect, it } from "vitest";

import { repartirEnteros } from "@/utils/inversores";

const suma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

describe("repartirEnteros", () => {
  it("dos inversores iguales con un total impar: uno lleva uno más", () => {
    expect(repartirEnteros(575, [160, 160])).toEqual([288, 287]);
  });

  it("tres iguales: redondear cada uno daría 99 en vez de 100", () => {
    const partes = repartirEnteros(100, [50, 50, 50]);
    expect(suma(partes)).toBe(100);
    expect(partes).toEqual([34, 33, 33]);
  });

  it("en proporción a la potencia", () => {
    expect(repartirEnteros(300, [100, 50])).toEqual([200, 100]);
    expect(suma(repartirEnteros(1001, [460, 330, 125]))).toBe(1001);
  });

  it("un inversor sin potencia no recibe paneles", () => {
    expect(repartirEnteros(10, [0, 5])).toEqual([0, 10]);
    expect(repartirEnteros(10, [0, 0])).toEqual([0, 0]);
  });
});
