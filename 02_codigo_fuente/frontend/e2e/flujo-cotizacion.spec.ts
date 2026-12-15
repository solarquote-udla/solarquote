import { expect, test } from "@playwright/test";

import { statSync } from "node:fs";
import path from "node:path";

import { CAPTURAS, capturar, iniciarSesion, sinMosaicosDelMapa, sufijo } from "./apoyo.ts";

const TERRENO = [
  [0, 0],
  [29, -26],
  [122, 100],
  [92, 122],
];

/**
 * Cantidades que da la fórmula para 6 bloques de 10 × 28. En la proforma
 * real de referencia SOP_V y SOP_V_E van 695 y 349: Santiago pasó un
 * soporte de intermedio a extremo a mano. La suma, 1.044, es la misma.
 */
const MATERIALES: Record<string, string> = {
  VAR1650: "870",
  VAR1350: "1044",
  HEX_V18MM: "1914",
  SOP_A: "870",
  SOP_V: "696",
  SOP_V_E: "348",
  ANT_B: "1740",
  ANT_VAR: "1740",
  CLAMP_F: "240",
  CLAMP_I: "3240",
};

const PNG_DE_PRUEBA = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** Así se muestran las cantidades en pantalla: 1044 → 1.044. */
function conMiles(cantidad: string) {
  return cantidad.replace(/\B(?=(\d{3})+$)/g, ".");
}

function rucDePrueba() {
  const aleatorio = String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
  return `179${aleatorio}001`;
}

test.describe.configure({ mode: "serial" });

let proforma = "";
let cotizacionId = "";

test("Caso de referencia: del cliente a la proforma", async ({ page }, info) => {
  await sinMosaicosDelMapa(page);
  await iniciarSesion(page);
  const marca = sufijo();

  await test.step("Paso 1: cliente, proyecto y terreno", async () => {
    await page.goto("/generar");
    await page.getByRole("button", { name: "+ Nuevo cliente" }).click();
    const dialogo = page.getByRole("dialog", { name: "Nuevo cliente" });
    await dialogo.getByLabel("Nombre o razón social").fill(`Cliente referencia E2E ${marca}`);
    await dialogo.getByRole("textbox", { name: /^Identificación/ }).fill(rucDePrueba());
    await dialogo.getByRole("textbox", { name: /^Correo/ }).fill("compras@cliente-referencia.example.com");
    await dialogo.getByRole("textbox", { name: /^Teléfono/ }).fill("099 123 4567");
    await dialogo.getByRole("button", { name: "Registrar cliente" }).click();
    await expect(dialogo).toBeHidden();

    await page.getByLabel("Nombre del proyecto").fill(`Planta de referencia E2E ${marca}`);
    await page.getByLabel("Dirección o lugar").fill("-1.0500, -80.4500");
    await page.getByRole("button", { name: "Buscar", exact: true }).click();

    await page.getByRole("button", { name: "Ingresar por coordenadas" }).click();
    for (const [i, [x, y]] of TERRENO.entries()) {
      for (const [eje, valor] of [["x", x], ["y", y]] as const) {
        const campo = page.getByLabel(`Vértice ${i + 1}, ${eje}`);
        await campo.fill(String(valor));
        await campo.press("Enter");
      }
    }
    await expect(page.getByTestId("area-terreno")).toContainText("5.878");
    await capturar(page, info, "01-terreno");
    await page.getByRole("button", { name: /Siguiente/ }).click();
    await expect(page).toHaveURL(/\/equipo$/);
  });

  await test.step("Paso 2: panel de 720 W y 4 inversores de 300 kW", async () => {
    await page.getByRole("textbox", { name: /^Potencia objetivo/ }).fill("1209.6");
    await page.getByRole("list", { name: "Paneles del catálogo" }).getByRole("button", { name: /720 Wp/ }).last().click();
    const inversor1 = page.getByRole("listitem", { name: "Inversor 1" });
    await inversor1.getByRole("combobox").selectOption({ label: "Huawei SUN2000-330KTL-H1 · 300 kW" });
    await page.getByRole("button", { name: "Guardar y calcular" }).click();
    const configurados = page.getByRole("list", { name: "Inversores configurados" }).getByRole("listitem", { name: /^Inversor \d+$/ });
    await expect(configurados).toHaveCount(4);
    await expect(page.getByRole("button", { name: "Guardar y calcular" })).toBeDisabled();
    await capturar(page, info, "02-equipo");
    await page.getByRole("button", { name: /Siguiente/ }).click();
    await expect(page).toHaveURL(/\/layout$/);
  });

  await test.step("Paso 3: layout de bloques 10 × 28 con pasillos de 1,5 m", async () => {
    await page.getByLabel("Paneles en el largo (L)").fill("10");
    await page.getByRole("button", { name: "Ingresar a mano" }).click();
    const ancho = page.getByLabel("Paneles en el ancho (A)");
    await expect(ancho).toBeEnabled();
    await ancho.fill("28");
    await page.getByLabel("Pasillo entre columnas (m)").fill("1,5");
    await page.getByLabel("Pasillo dentro de la columna (m)").fill("1,5");
    await page.getByRole("button", { name: "Generar layout" }).click();
    const resumen = page.getByRole("complementary").last();
    await expect(resumen.getByText("1.680", { exact: true })).toBeVisible();
    await expect(resumen.getByText("1.209,6", { exact: true })).toBeVisible();
    await expect(resumen.getByRole("row", { name: "A 10 × 28 280 6 Sí" })).toBeVisible();
    await expect(page.getByRole("application", { name: /6 bloques/ })).toBeVisible();
    await capturar(page, info, "03-layout-mapa");
    await page.getByRole("tab", { name: "Plano" }).click();
    await expect(page.getByRole("tab", { name: "Plano" })).toHaveAttribute("aria-selected", "true");
    await capturar(page, info, "04-layout-plano");
    await page.getByRole("button", { name: /Confirmar layout/ }).click();
    await expect(page).toHaveURL(/\/confirmacion$/);
  });

  await test.step("Confirmación: el diseño se revisa y se emite la cotización", async () => {
    const resumen = page.getByRole("complementary").last();
    await expect(resumen.getByRole("row", { name: "A 10 28 6 Compacto" })).toBeVisible();
    await expect(resumen.getByRole("definition").filter({ hasText: "SUN2000-330KTL-H1" })).toHaveCount(4);
    await capturar(page, info, "05-confirmacion");
    await page.getByRole("button", { name: "Confirmar y generar cotización" }).click();
    await expect(page).toHaveURL(/\/cotizaciones\/\d+$/);
    cotizacionId = page.url().split("/").pop()!;
  });

  await test.step("Cotización: materiales de la fórmula f(L, A, B)", async () => {
    const etiqueta = page.getByText(/^Proforma CT-\d{3}-\d{4}$/);
    await expect(etiqueta).toBeVisible();
    proforma = (await etiqueta.textContent())!.replace("Proforma ", "");
    await expect(page.getByRole("row", { name: "10 28 6" })).toBeVisible();
    for (const [codigo, cantidad] of Object.entries(MATERIALES)) {
      const fila = page.getByRole("row").filter({ has: page.getByRole("cell", { name: codigo, exact: true }) });
      await expect(fila.getByRole("cell").nth(2)).toHaveText(conMiles(cantidad));
    }
    await expect(page.getByRole("img", { name: "Plano del layout solar" })).toBeVisible();
    await capturar(page, info, "06-cotizacion");
  });

  await test.step("Proforma: descarga en Word y Excel", async () => {
    for (const [boton, extension] of [["Descargar Word", "docx"], ["Descargar Excel", "xlsx"]] as const) {
      const descarga = page.waitForEvent("download");
      await page.getByRole("button", { name: boton }).click();
      const archivo = await descarga;
      expect(archivo.suggestedFilename()).toMatch(new RegExp(`CT-\\d{3}-\\d{4}.*\\.${extension}$`));
      const destino = path.join(CAPTURAS, `07-proforma.${extension}`);
      await archivo.saveAs(destino);
      expect(statSync(destino).size).toBeGreaterThan(10_000);
      await info.attach(`proforma.${extension}`, { path: destino });
    }
  });
});

test("Caso de referencia: despacho en planta y recepción en terreno", async ({ page }, info) => {
  test.skip(!cotizacionId, "Necesita la cotización que emite la prueba anterior");
  await sinMosaicosDelMapa(page);
  await iniciarSesion(page);

  await test.step("Despacho: una varilla menos con su justificación", async () => {
    await page.goto("/validacion/despacho");
    await page.getByRole("searchbox", { name: "Buscar cotización" }).fill(proforma);
    await page.getByRole("link", { name: new RegExp(proforma) }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/despacho/${cotizacionId}$`));
    for (const [codigo, cantidad] of Object.entries(MATERIALES)) {
      await expect(page.getByLabel(`Despachada ${codigo}`, { exact: true })).toHaveValue(cantidad);
    }
    await page.getByLabel("Despachada VAR1350", { exact: true }).fill("1043");
    for (const [i, campo] of ["Fabricó", "Soldó", "Contó", "Despachó"].entries()) {
      await page.getByLabel(new RegExp(`^${campo}`)).fill(`Operario ${i + 1}`);
    }
    await page.getByLabel(/^Destino/).fill("Planta de referencia");
    await page.getByLabel(/^Justificación de diferencias/).fill("Una varilla de 1350 salió torcida y se repone en el siguiente envío.");
    await capturar(page, info, "08-despacho");
    await page.getByRole("button", { name: "Confirmar despacho" }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/seguimiento/${cotizacionId}$`));
    const varilla = page.getByRole("row").filter({ has: page.getByRole("cell", { name: /^VAR1350/ }) });
    await expect(varilla.getByRole("cell").nth(3)).toHaveText("1.043");
    await expect(varilla.getByRole("cell").nth(4)).toHaveText("-1");
    await capturar(page, info, "09-reporte-despacho");
  });

  await test.step("Recepción: llega lo despachado", async () => {
    await page.goto("/validacion/recepcion");
    await page.getByRole("searchbox", { name: "Buscar cotización" }).fill(proforma);
    await page.getByRole("link", { name: new RegExp(proforma) }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/recepcion/${cotizacionId}$`));
    for (const codigo of Object.keys(MATERIALES)) {
      await page.getByRole("group", { name: `Estado de ${codigo}`, exact: true }).getByRole("button", { name: "OK", exact: true }).click();
    }
    await page.getByRole("group", { name: "Estado de LOG", exact: true }).getByRole("button", { name: "OK", exact: true }).click();
    await page.getByLabel(/^Recibido por/).fill("Instalador de obra");
    await page.getByTestId("foto-recepcion").setInputFiles({ name: "lote-en-obra.png", mimeType: "image/png", buffer: PNG_DE_PRUEBA });
    await capturar(page, info, "10-recepcion");
    await page.getByRole("button", { name: "Generar reporte de recepción" }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/seguimiento/${cotizacionId}$`));
    const etapas = page.getByRole("list", { name: "Estado de la propuesta" }).getByRole("listitem");
    await expect(etapas.nth(2)).toContainText("Instalador de obra");
    await capturar(page, info, "11-reporte-recepcion");
  });

  await test.step("Seguimiento: la propuesta termina instalada", async () => {
    page.once("dialog", (dialogo) => void dialogo.accept());
    await page.getByRole("button", { name: "Marcar como instalada" }).click();
    await expect(page.getByRole("button", { name: "Marcar como instalada" })).toBeHidden();
    const etapas = page.getByRole("list", { name: "Estado de la propuesta" }).getByRole("listitem");
    await expect(etapas).toHaveCount(4);
    await expect(etapas.nth(3)).toContainText("Instalada");
    await expect(etapas.nth(3)).not.toContainText(/siguiente|pendiente/);
    await capturar(page, info, "12-seguimiento-instalada");
  });
});
