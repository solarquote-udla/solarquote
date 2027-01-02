/**
 * Colores de inversor legibles en los dos temas (revisión del PR #45).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { colorInversor } from "@/utils/inversores";

describe("Colores de inversor", () => {
  it("cada color de texto tiene su variante para el tema claro", () => {
    for (let i = 0; i < 8; i++) {
      expect(colorInversor(i).texto).toMatch(/^text-[a-z]+-400 claro:text-[a-z]+-(700|800)$/);
    }
  });

  it("en el tema claro el texto no repite el tono del borde de su tarjeta (SQ-171)", () => {
    for (let i = 0; i < 8; i++) {
      const { texto, tarjeta } = colorInversor(i);
      const tonoTexto = texto.split("claro:text-")[1];
      const tonoBorde = tarjeta.replace("border-", "");
      expect(tonoTexto).not.toBe(tonoBorde);
    }
  });

  it("la variante claro está declarada en index.css", () => {
    const css = readFileSync(join(__dirname, "..", "index.css"), "utf8");
    expect(css).toMatch(/@custom-variant claro \(&:where\(\[data-tema="claro"\], \[data-tema="claro"\] \*\)\);/);
  });
});

/** Todos los .ts y .tsx de src, sin las pruebas */
function archivosFuente(carpeta: string): string[] {
  return readdirSync(carpeta).flatMap((nombre) => {
    const ruta = join(carpeta, nombre);
    if (statSync(ruta).isDirectory()) return nombre === "__tests__" ? [] : archivosFuente(ruta);
    return /\.tsx?$/.test(nombre) ? [ruta] : [];
  });
}

describe("Colores de avisos en el tema oscuro (revisión del 30 de diciembre)", () => {
  it("cada tono claro u oscuro de verde, ámbar o rojo que se usa en texto, fondo o borde está ajustado en el tema oscuro", () => {
    // Los tonos 400 a 600 no se invierten (botones y puntos de estado). Los demás, sin su
    // variable en el @theme, quedan con el valor de Tailwind pensado para fondo claro: por
    // ejemplo, text-green-900 sobre bg-green-50 no se leía en el Paso 2.
    const src = join(__dirname, "..");
    const css = readFileSync(join(src, "index.css"), "utf8");
    const temaOscuro = css.slice(css.indexOf("@theme"), css.indexOf(":root[data-tema=\"claro\"]"));
    const usados = new Set<string>();
    for (const archivo of archivosFuente(src)) {
      for (const m of readFileSync(archivo, "utf8").matchAll(/(?<![:\w-])(?:text|bg|border)-(green|amber|red)-(\d{2,3})\b/g)) {
        const tono = Number(m[2]);
        if (tono < 400 || tono > 600) usados.add(`${m[1]}-${m[2]}`);
      }
    }
    const faltan = [...usados].filter((c) => !temaOscuro.includes(`--color-${c}:`));
    expect(faltan).toEqual([]);
  });
});
