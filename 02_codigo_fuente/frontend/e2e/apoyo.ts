import { expect, type Page, type TestInfo } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";

export const CAPTURAS = process.env.E2E_CAPTURAS ?? path.join(import.meta.dirname, "..", "e2e-resultados", "capturas");

export function credenciales() {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;
  if (!email || !password) throw new Error("Faltan E2E_EMAIL y E2E_PASSWORD: el usuario Gerente con el que se corre la prueba.");
  return { email, password };
}

/** Usuario con el perfil Personal de Producción. Si falta, la prueba de ese perfil se salta. */
export function credencialesProduccion() {
  const email = process.env.E2E_PRODUCCION_EMAIL;
  const password = process.env.E2E_PRODUCCION_PASSWORD;
  return email && password ? { email, password } : null;
}

export async function iniciarSesion(page: Page, cuenta = credenciales()) {
  const { email, password } = cuenta;
  await page.goto("/login");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("button[type=submit]").click();
  await expect(page).not.toHaveURL(/\/login/);
}

/** Sin internet hacia los mosaicos del mapa la prueba no se cuelga esperándolos. */
export async function sinMosaicosDelMapa(page: Page) {
  await page.route(/arcgisonline|tile\.openstreetmap|nominatim/, (ruta) => ruta.abort());
}

/**
 * La página se desplaza dentro de <main>, no en el documento: para que la
 * captura salga completa se agranda la ventana al alto del contenido.
 */
export async function capturar(page: Page, info: TestInfo, nombre: string) {
  mkdirSync(CAPTURAS, { recursive: true });
  const archivo = path.join(CAPTURAS, `${nombre}.png`);
  const ventana = page.viewportSize()!;
  const alto = Number(await page.evaluate("Math.max(...[...document.querySelectorAll('*')].map((e) => e.scrollHeight))"));
  await page.setViewportSize({ width: ventana.width, height: Math.min(Math.max(alto, ventana.height), 6000) });
  await page.waitForTimeout(300);
  await page.screenshot({ path: archivo, fullPage: true });
  await page.setViewportSize(ventana);
  await info.attach(nombre, { path: archivo, contentType: "image/png" });
}

export function sufijo() {
  return new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "");
}
