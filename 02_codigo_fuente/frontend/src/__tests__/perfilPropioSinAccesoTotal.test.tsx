/**
 * Un usuario sin acceso total que mira su propio perfil (RF-11).
 *
 * `soloLectura` junta dos razones para deshabilitar la edición (el
 * perfil es de acceso total, o es el propio), pero el aviso de "Acceso
 * total" solo debe salir cuando el perfil realmente lo tiene — si no,
 * alguien con un perfil restringido ve un mensaje falso sobre su propio
 * perfil (encontrado revisando Perfiles en vivo).
 */
import { screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PerfilesPage } from "@/pages/PerfilesPage";

import { montar } from "./utilidades";

const ADMIN_LIMITADO = { id: 3, nombre: "Admin Limitado QA", es_sistema: false, acceso_total: false };

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 5, nombre: "Admin", email: "a@x.com", perfil: ADMIN_LIMITADO, permisos: ["perfiles", "usuarios"], activo: true },
    refrescarSesion: vi.fn(async () => undefined),
  }),
}));
vi.mock("@/services/seguridad", () => ({
  listarPermisos: vi.fn(async () => [
    { codigo: "perfiles", nombre: "Perfiles", grupo: "CONFIGURACIÓN", descripcion: "" },
    { codigo: "usuarios", nombre: "Usuarios", grupo: "CONFIGURACIÓN", descripcion: "" },
  ]),
  listarPerfiles: vi.fn(async () => [
    { ...ADMIN_LIMITADO, descripcion: null, permisos: ["perfiles", "usuarios"], total_usuarios: 1 },
  ]),
  crearPerfil: vi.fn(),
  actualizarPerfil: vi.fn(),
  eliminarPerfil: vi.fn(),
}));

afterEach(() => {
  vi.clearAllMocks();
});

describe("Perfiles: el propio, sin acceso total", () => {
  it("no muestra el aviso de acceso total en un perfil que no lo tiene", async () => {
    montar(<PerfilesPage />, "/seguridad/perfiles", ["/seguridad/perfiles"]);

    expect(await screen.findByText("Es tu propio perfil: sus permisos solo los cambia un Gerente General u otro usuario con el permiso Perfiles.")).toBeTruthy();
    expect(screen.queryByText(/Acceso total: tiene todas las opciones/)).toBeNull();
  });
});
