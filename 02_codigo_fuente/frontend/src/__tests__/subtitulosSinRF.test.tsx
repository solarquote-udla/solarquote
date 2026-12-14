/**
 * Los subtítulos de las pantallas de administración no muestran el código
 * del requerimiento (RF-xx): es de la tesis, no del usuario (revisión del
 * 14 de diciembre).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const PAGINAS = ["ClientesPage", "UsuariosPage", "PerfilesPage", "MaterialesPage", "PreciosPage", "InversoresPage", "PanelesPage"];

/** El código sin comentarios: los RF-xx de los comentarios sí se quedan. */
function sinComentarios(codigo: string): string {
  return codigo.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("subtítulos sin RF-xx", () => {
  it.each(PAGINAS)("%s no muestra RF-xx en pantalla", (pagina) => {
    const codigo = sinComentarios(readFileSync(join(__dirname, "..", "pages", `${pagina}.tsx`), "utf8"));
    expect(codigo).not.toMatch(/RF-\d+/);
    expect(codigo).not.toMatch(/ — /);
  });
});
