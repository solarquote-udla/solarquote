/**
 * El Paso 3 se llama "Layout": los caminos salieron de la pantalla en la
 * revisión del 2 de diciembre (encontrado por Esteban en el #128).
 */
import { describe, expect, it } from "vitest";

import { PASOS } from "@/components/asistente";
import { etiquetaRetomar } from "@/utils/proyectos";
import type { Proyecto } from "@/types/api";

describe("Nombre del Paso 3", () => {
  it("la barra de pasos dice Layout, sin caminos", () => {
    expect(PASOS.map((p) => p.etiqueta)).toEqual(["Terreno", "Panel + Inversor", "Layout"]);
  });

  it("el historial y el inicio retoman en Layout", () => {
    const proyecto = (tiene_layout: boolean) => ({ tiene_terreno: true, tiene_equipo: true, tiene_layout }) as Proyecto;
    expect(etiquetaRetomar(proyecto(false), 3)).toBe("Continuar en Layout");
    expect(etiquetaRetomar(proyecto(true), 3)).toBe("Abrir Layout");
  });
});
