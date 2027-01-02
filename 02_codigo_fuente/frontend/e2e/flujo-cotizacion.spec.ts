import { expect, test, type Page, type TestInfo } from "@playwright/test";

import { statSync } from "node:fs";
import path from "node:path";

import { CAPTURAS, capturar, credencialesProduccion, iniciarSesion, sinMosaicosDelMapa, sufijo } from "./apoyo.ts";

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

/**
 * Cada envío necesita una foto distinta: el backend rechaza una foto que ya
 * se subió en otro despacho o recepción. Los bytes de más van después del
 * final del PNG, así la imagen sigue siendo la misma.
 */
function fotoNueva(nombre: string) {
  const marca = Buffer.from(`${nombre}-${Date.now()}-${Math.random()}`);
  return { name: nombre, mimeType: "image/png", buffer: Buffer.concat([PNG_DE_PRUEBA, marca]) };
}

/** Así se muestran las cantidades en pantalla: 1044 → 1.044. */
function conMiles(cantidad: string) {
  return cantidad.replace(/\B(?=(\d{3})+$)/g, ".");
}

function rucDePrueba() {
  const aleatorio = String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
  return `179${aleatorio}001`;
}

/** Marca cada material del lote con todo lo cotizado; la logística no se despacha. */
async function marcarTodo(page: Page) {
  for (const [codigo, cantidad] of Object.entries(MATERIALES)) {
    await page.getByRole("button", { name: `Enviar todo ${codigo}`, exact: true }).click();
    await expect(page.getByLabel(`Despachada ${codigo}`, { exact: true })).toHaveValue(cantidad);
  }
  await expect(page.getByLabel("Despachada LOG", { exact: true })).toHaveCount(0);
}

/** Quien recibe escribe cuánto llegó; el estado lo pone el sistema. */
async function llegoTodo(page: Page, codigos: string[]) {
  for (const codigo of codigos) {
    await page.getByRole("button", { name: `Llegó todo ${codigo}`, exact: true }).click();
  }
}

async function confirmarRecepcion(page: Page, id: string) {
  await page.getByLabel(/^Recibido por/).fill("Instalador de obra");
  await page.getByTestId("foto-recepcion").setInputFiles(fotoNueva("lote-en-obra.png"));
  await page.getByTestId("foto-guia").setInputFiles(fotoNueva("guia-firmada.png"));
  await page.getByRole("button", { name: "Generar reporte de recepción" }).click();
  await expect(page).toHaveURL(new RegExp(`/validacion/seguimiento/${id}$`));
}

test.describe.configure({ mode: "serial" });

let proforma = "";
let cotizacionId = "";

/**
 * Del cliente a la cotización emitida, como Gerente General. Devuelve el
 * número de proforma y el id de la cotización. Con `capturas` en falso
 * sirve para preparar una cotización nueva en otra prueba.
 */
async function emitirCotizacion(page: Page, info: TestInfo, capturas = true) {
  const marca = sufijo();
  const captura = async (nombre: string) => {
    if (capturas) await capturar(page, info, nombre);
  };
  let numero = "";
  let id = "";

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
    await captura("01-terreno");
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
    await captura("02-equipo");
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
    await captura("03-layout-mapa");
    await page.getByRole("tab", { name: "Plano" }).click();
    await expect(page.getByRole("tab", { name: "Plano" })).toHaveAttribute("aria-selected", "true");
    await captura("04-layout-plano");
    await page.getByRole("button", { name: /Confirmar layout/ }).click();
    await expect(page).toHaveURL(/\/confirmacion$/);
  });

  await test.step("Confirmación: el diseño se revisa y se emite la cotización", async () => {
    const resumen = page.getByRole("complementary").last();
    await expect(resumen.getByRole("row", { name: "A 10 28 6 Compacto" })).toBeVisible();
    await expect(resumen.getByRole("definition").filter({ hasText: "SUN2000-330KTL-H1" })).toHaveCount(4);
    await captura("05-confirmacion");
    await page.getByRole("button", { name: "Confirmar y generar cotización" }).click();
    await expect(page).toHaveURL(/\/cotizaciones\/\d+$/);
    id = page.url().split("/").pop()!;
  });

  await test.step("Cotización: materiales de la fórmula f(L, A, B)", async () => {
    const etiqueta = page.getByText(/^Proforma CT-\d{3}-\d{4}$/);
    await expect(etiqueta).toBeVisible();
    numero = (await etiqueta.textContent())!.replace("Proforma ", "");
    await expect(page.getByRole("row", { name: "10 28 6" })).toBeVisible();
    for (const [codigo, cantidad] of Object.entries(MATERIALES)) {
      const fila = page.getByRole("row").filter({ has: page.getByRole("cell", { name: codigo, exact: true }) });
      await expect(fila.getByRole("cell").nth(2)).toHaveText(conMiles(cantidad));
    }
    await expect(page.getByRole("img", { name: "Plano del layout solar" })).toBeVisible();
    await captura("06-cotizacion");
  });

  return { numero, id };
}

test("Caso de referencia: del cliente a la proforma", async ({ page }, info) => {
  await sinMosaicosDelMapa(page);
  await iniciarSesion(page);
  ({ numero: proforma, id: cotizacionId } = await emitirCotizacion(page, info));

  await test.step("Proforma: descarga en PDF y Excel", async () => {
    for (const [boton, extension] of [["Descargar PDF", "pdf"], ["Descargar Excel", "xlsx"]] as const) {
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
    await marcarTodo(page);
    await page.getByLabel("Despachada VAR1350", { exact: true }).fill("1043");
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

  await test.step("Recepción: llega lo despachado, pero la varilla que falta no deja cerrar", async () => {
    await page.goto("/validacion/recepcion");
    await page.getByRole("searchbox", { name: "Buscar cotización" }).fill(proforma);
    await page.getByRole("link", { name: new RegExp(proforma) }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/recepcion/${cotizacionId}$`));
    await llegoTodo(page, Object.keys(MATERIALES));
    await expect(page.getByTestId("estado-VAR1650")).toHaveText("OK");
    await expect(page.getByTestId("estado-VAR1350")).toHaveText("Pendiente");
    await expect(page.getByTestId("fila-VAR1350")).toContainText("Falta despachar 1");
    await capturar(page, info, "10-recepcion");
    await confirmarRecepcion(page, cotizacionId);
    await expect(page.getByText("Falta material por enviar")).toBeVisible();
    await expect(page.getByRole("button", { name: "Marcar como instalada" })).toBeHidden();
  });

  await test.step("La varilla que faltaba sale en otro despacho y llega", async () => {
    await page.getByRole("link", { name: "Registrar otro despacho" }).click();
    await expect(page.getByLabel(/^Despachada /)).toHaveCount(1);
    await page.getByRole("button", { name: "Enviar todo VAR1350", exact: true }).click();
    await page.getByLabel(/^Destino/).fill("Planta de referencia");
    await page.getByRole("button", { name: "Confirmar despacho" }).click();
    await expect(page.getByText("Reporte de despacho 2")).toBeVisible();
    await page.getByRole("link", { name: "Registrar otra recepción" }).click();
    await llegoTodo(page, ["VAR1350"]);
    await confirmarRecepcion(page, cotizacionId);
    await expect(page.getByText("Reporte de recepción 2")).toBeVisible();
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

test("Personal de Producción: despacho completo y recepción con faltantes", async ({ page }, info) => {
  const produccion = credencialesProduccion();
  test.skip(!produccion, "Necesita E2E_PRODUCCION_EMAIL y E2E_PRODUCCION_PASSWORD");
  await sinMosaicosDelMapa(page);

  let numero = "";
  let id = "";
  await test.step("El Gerente emite una cotización nueva", async () => {
    await iniciarSesion(page);
    ({ numero, id } = await emitirCotizacion(page, info, false));
    await page.getByRole("button", { name: "Salir" }).click();
    await expect(page).toHaveURL(/\/login/);
  });

  await test.step("Producción solo ve la validación de materiales", async () => {
    await iniciarSesion(page, produccion!);
    // El Gerente salió desde la cotización: Producción no debe caer ahí (PR #163)
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
    const menu = page.getByRole("navigation", { name: "Menú principal" });
    await expect(menu.getByRole("link", { name: "Despacho en planta" })).toBeVisible();
    await expect(menu.getByRole("link", { name: "Recepción en terreno" })).toBeVisible();
    for (const opcion of ["Generar layout solar", "Cargar boceto", "Cotizaciones", "Proyectos en curso", "Clientes", "Precios unitarios", "Usuarios"]) {
      await expect(menu.getByRole("link", { name: opcion })).toHaveCount(0);
    }
    await capturar(page, info, "13-produccion-menu");
    for (const ruta of ["/generar", `/cotizaciones/${id}`, "/seguridad/usuarios"]) {
      await page.goto(ruta);
      await expect(page).toHaveURL(/\/sin-permisos$/);
    }
  });

  await test.step("Despacho: salen todos los materiales cotizados", async () => {
    await page.goto("/validacion/despacho");
    await page.getByRole("searchbox", { name: "Buscar cotización" }).fill(numero);
    await page.getByRole("link", { name: new RegExp(numero) }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/despacho/${id}$`));
    await marcarTodo(page);
    await page.getByLabel(/^Destino/).fill("Planta de referencia");
    await page.getByRole("button", { name: "Confirmar despacho" }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/seguimiento/${id}$`));
    const varilla = page.getByRole("row").filter({ has: page.getByRole("cell", { name: /^VAR1650/ }) });
    await expect(varilla.getByRole("cell").nth(4)).toHaveText("0");
  });

  await test.step("Recepción: faltan 2 varillas de 1650", async () => {
    await page.goto("/validacion/recepcion");
    await page.getByRole("searchbox", { name: "Buscar cotización" }).fill(numero);
    await page.getByRole("link", { name: new RegExp(numero) }).click();
    await expect(page).toHaveURL(new RegExp(`/validacion/recepcion/${id}$`));
    await llegoTodo(page, Object.keys(MATERIALES));
    await page.getByLabel("Recibidas VAR1650", { exact: true }).fill("868");
    await page.getByLabel("Observación VAR1650", { exact: true }).fill("Llegaron 2 varillas dobladas por el transporte.");
    await expect(page.getByTestId("estado-VAR1650")).toHaveText("Pendiente");
    await capturar(page, info, "14-recepcion-con-faltantes");
    await confirmarRecepcion(page, id);
    await expect(page.getByText(/10 de 10 materiales revisados · 1 pendiente$/)).toBeVisible();
    await expect(page.getByText("Llegaron 2 varillas dobladas por el transporte.")).toBeVisible();
    const filas = page.getByRole("row").filter({ has: page.getByRole("cell", { name: /^VAR1650/ }) });
    await expect(filas.last().getByRole("cell").nth(2)).toHaveText("868");
    await expect(filas.last().getByRole("cell").nth(3)).toHaveText("-2");
  });

  await test.step("Recepción: llegan las 2 que se repusieron", async () => {
    await page.getByRole("link", { name: "Registrar otra recepción" }).click();
    await expect(page.getByLabel(/^Recibidas /)).toHaveCount(1);
    await llegoTodo(page, ["VAR1650"]);
    await expect(page.getByTestId("estado-VAR1650")).toHaveText("OK");
    await confirmarRecepcion(page, id);
  });

  await test.step("Seguimiento: Producción marca la propuesta como instalada", async () => {
    page.once("dialog", (dialogo) => void dialogo.accept());
    await page.getByRole("button", { name: "Marcar como instalada" }).click();
    const etapas = page.getByRole("list", { name: "Estado de la propuesta" }).getByRole("listitem");
    await expect(etapas.nth(3)).toContainText("Instalada");
    await expect(etapas.nth(3)).not.toContainText(/siguiente|pendiente/);
    await capturar(page, info, "15-produccion-instalada");
  });
});
