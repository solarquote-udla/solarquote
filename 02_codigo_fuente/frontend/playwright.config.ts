/**
 * Pruebas de extremo a extremo (SQ-137) con Playwright.
 *
 * Recorren las pantallas reales contra un sistema levantado: frontend,
 * backend, calc-service y la base. En el CI corren en el job e2e, que
 * levanta todo en el runner; en local se corren a mano. Ver e2e/README.md.
 *
 *   E2E_EMAIL=... E2E_PASSWORD=... npm run e2e
 */
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-resultados/artefactos",
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "./e2e-resultados/reporte", open: "never" }],
    ["json", { outputFile: "./e2e-resultados/resultados.json" }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    locale: "es-EC",
    timezoneId: "America/Guayaquil",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
});
