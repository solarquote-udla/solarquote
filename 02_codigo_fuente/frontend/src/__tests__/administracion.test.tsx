import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hayCambiosPendientes } from "@/hooks/useCambiosSinGuardar";
import { ClientesPage } from "@/pages/ClientesPage";
import { PerfilesPage } from "@/pages/PerfilesPage";
import { UsuarioFormPage } from "@/pages/UsuarioFormPage";
import { UsuariosPage } from "@/pages/UsuariosPage";
import * as clientes from "@/services/clientes";
import * as seguridad from "@/services/seguridad";

import { montar } from "./utilidades";

const TODOS = ["generar_layout", "cargar_boceto", "historial", "despacho", "recepcion", "clientes", "inversores", "materiales", "precios", "perfiles", "usuarios"];
const GG = { id: 1, nombre: "Gerente General", es_sistema: true, acceso_total: true };
const PP = { id: 2, nombre: "Personal de Producción", es_sistema: true, acceso_total: false };

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    usuario: { id: 1, nombre: "Admin", email: "a@x.com", perfil: GG, permisos: TODOS, activo: true },
    refrescarSesion: vi.fn(async () => undefined),
  }),
}));
vi.mock("@/services/clientes", () => ({
  buscarClientes: vi.fn(async () => []),
  crearCliente: vi.fn(),
  actualizarCliente: vi.fn(),
  darDeBajaCliente: vi.fn(),
  reactivarCliente: vi.fn(),
}));
vi.mock("@/services/seguridad", () => ({
  listarPermisos: vi.fn(async () => [
    { codigo: "clientes", nombre: "Clientes", grupo: "CONFIGURACIÓN", descripcion: "" },
    { codigo: "despacho", nombre: "Despacho en planta", grupo: "OPERACIONES", descripcion: "" },
  ]),
  listarPerfiles: vi.fn(async () => [
    { ...GG, descripcion: null, permisos: TODOS, total_usuarios: 1 },
    { ...PP, descripcion: null, permisos: ["despacho"], total_usuarios: 1 },
  ]),
  crearPerfil: vi.fn(),
  actualizarPerfil: vi.fn(),
  eliminarPerfil: vi.fn(),
  listarUsuarios: vi.fn(async () => [
    { id: 1, nombre: "Admin", email: "a@x.com", perfil: GG, activo: true, debe_cambiar_password: false, ultimo_acceso: null, created_at: "", estado: "activo", bloqueado: false },
    { id: 2, nombre: "Operario", email: "o@x.com", perfil: PP, activo: true, debe_cambiar_password: false, ultimo_acceso: null, created_at: "", estado: "activo", bloqueado: false },
  ]),
  obtenerUsuario: vi.fn(),
  crearUsuario: vi.fn(),
  actualizarUsuario: vi.fn(),
  restablecerPassword: vi.fn(async () => ({})),
}));

beforeEach(() => {
  vi.spyOn(window, "confirm").mockReturnValue(false);
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

async function salirPorMenu() {
  await act(async () => fireEvent.click(screen.getByText("MENU HISTORIAL")));
}

describe("Clientes", () => {
  const pagina = () => montar(<ClientesPage />, "/clientes", ["/clientes"]);

  it("formulario con datos escritos: salir pregunta; cancelar el formulario deja de contar", async () => {
    pagina();
    fireEvent.click(await screen.findByText("Nuevo cliente"));
    expect(hayCambiosPendientes()).toBe(false);
    fireEvent.change(screen.getByLabelText(/Nombre o razón social/), { target: { value: "Solar SA" } });
    expect(hayCambiosPendientes()).toBe(true);
    await salirPorMenu();
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(screen.queryByText("HISTORIAL")).toBeNull();
    fireEvent.click(screen.getByText("Cancelar"));
    expect(hayCambiosPendientes()).toBe(false);
  });

  it("doble clic en Registrar crea el cliente una sola vez", async () => {
    vi.mocked(clientes.crearCliente).mockResolvedValue({ id: 3, nombre: "Solar SA" } as never);
    pagina();
    fireEvent.click(await screen.findByText("Nuevo cliente"));
    fireEvent.change(screen.getByLabelText(/Nombre o razón social/), { target: { value: "Solar SA" } });
    fireEvent.change(screen.getByLabelText(/^Identificación/), { target: { value: "1710034065001" } });
    fireEvent.change(screen.getByLabelText(/^Correo/), { target: { value: "solar@example.com" } });
    fireEvent.change(screen.getByLabelText(/^Teléfono/), { target: { value: "0991234567" } });
    const registrar = screen.getByText("Registrar cliente");
    await act(async () => {
      fireEvent.click(registrar);
      fireEvent.click(registrar);
    });
    expect(clientes.crearCliente).toHaveBeenCalledOnce();
  });

  describe("Baja de clientes (revisión del 16 de diciembre)", () => {
    const cliente = (id: number, nombre: string, total_proyectos: number) => ({
      id, nombre, tipo_identificacion: "ruc", identificacion: `171003406500${id}`, email: null, telefono: null, direccion: null, activo: true, total_proyectos,
    });

    it("con proyectos no ofrece la baja y explica por qué", async () => {
      vi.mocked(clientes.buscarClientes).mockResolvedValue([cliente(1, "Con trabajo", 2)] as never);
      pagina();
      const fila = (await screen.findByText("Con trabajo")).closest("tr")!;
      fireEvent.click(within(fila).getByText("Dar de baja"));
      expect(within(fila).getByText("No se puede dar de baja: tiene 2 proyectos. Se queda en la lista para no perder su historial.")).toBeTruthy();
      expect(within(fila).queryAllByText("Dar de baja")).toHaveLength(0);
      fireEvent.click(within(fila).getByText("Entendido"));
      expect(within(fila).getByText("Editar")).toBeTruthy();
      expect(clientes.darDeBajaCliente).not.toHaveBeenCalled();
    });

    it("sin proyectos se da de baja con un aviso corto", async () => {
      vi.mocked(clientes.buscarClientes).mockResolvedValue([cliente(1, "Sin trabajo", 0)] as never);
      vi.mocked(clientes.darDeBajaCliente).mockResolvedValue(undefined as never);
      pagina();
      const fila = (await screen.findByText("Sin trabajo")).closest("tr")!;
      fireEvent.click(within(fila).getByText("Dar de baja"));
      expect(within(fila).getByText("No podrás crearle proyectos nuevos hasta reactivarlo.")).toBeTruthy();
      await act(async () => fireEvent.click(within(fila).getAllByText("Dar de baja").at(-1)!));
      expect(await screen.findByText("Sin trabajo fue dado de baja.")).toBeTruthy();
    });

    it("si el backend la rechaza por cotizaciones, muestra el motivo y cierra la confirmación", async () => {
      const detalle = "No se puede dar de baja a Sin proyecto: tiene 1 cotización. Se queda en la lista para no perder su historial.";
      vi.mocked(clientes.buscarClientes).mockResolvedValue([cliente(1, "Sin proyecto", 0)] as never);
      vi.mocked(clientes.darDeBajaCliente).mockRejectedValue(
        new AxiosError("409", "ERR_BAD_REQUEST", undefined, undefined, {
          status: 409, statusText: "", data: { detail: detalle }, headers: {}, config: { headers: new AxiosHeaders() },
        } as never),
      );
      pagina();
      const fila = (await screen.findByText("Sin proyecto")).closest("tr")!;
      fireEvent.click(within(fila).getByText("Dar de baja"));
      await act(async () => fireEvent.click(within(fila).getAllByText("Dar de baja").at(-1)!));
      expect(await screen.findByText(detalle)).toBeTruthy();
      expect(within(fila).queryByText("No podrás crearle proyectos nuevos hasta reactivarlo.")).toBeNull();
      expect(within(fila).getByText("Editar")).toBeTruthy();
    });
  });
});

describe("Perfiles", () => {
  const pagina = () => montar(<PerfilesPage />, "/seguridad/perfiles", ["/seguridad/perfiles"]);

  it("perfil nuevo sin tocar no cuenta; con nombre escrito, salir pregunta", async () => {
    pagina();
    fireEvent.click(await screen.findByText("+ Nuevo perfil"));
    expect(hayCambiosPendientes()).toBe(false);
    fireEvent.change(screen.getByPlaceholderText("Ej. Ventas"), { target: { value: "Ventas" } });
    await salirPorMenu();
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(screen.queryByText("HISTORIAL")).toBeNull();
  });

  it("perfil nuevo con nombre escrito: cambiar a otro perfil también pregunta", async () => {
    pagina();
    fireEvent.click(await screen.findByText("+ Nuevo perfil"));
    fireEvent.change(screen.getByPlaceholderText("Ej. Ventas"), { target: { value: "Ventas" } });
    fireEvent.click(screen.getByText("Personal de Producción"));
    expect(window.confirm).toHaveBeenCalledOnce();
    expect((screen.getByPlaceholderText("Ej. Ventas") as HTMLInputElement).value).toBe("Ventas");
  });

  it("permiso cambiado en un perfil existente: salir pregunta", async () => {
    pagina();
    fireEvent.click(await screen.findByText("Personal de Producción"));
    fireEvent.click(screen.getByRole("switch", { name: "Clientes" }));
    expect(hayCambiosPendientes()).toBe(true);
    await salirPorMenu();
    expect(window.confirm).toHaveBeenCalledOnce();
  });
});

describe("Nuevo usuario", () => {
  const pagina = () => montar(<UsuarioFormPage />, "/seguridad/usuarios/nuevo", ["/seguridad/usuarios/nuevo"]);

  it("con datos escritos, salir pregunta", async () => {
    pagina();
    const nombre = await screen.findByLabelText(/Nombre completo/);
    expect(hayCambiosPendientes()).toBe(false);
    fireEvent.change(nombre, { target: { value: "Ana" } });
    await salirPorMenu();
    expect(window.confirm).toHaveBeenCalledOnce();
    expect(screen.queryByText("HISTORIAL")).toBeNull();
  });

  it("crear con doble clic envía una vez y vuelve a la lista sin preguntar", async () => {
    vi.mocked(seguridad.crearUsuario).mockResolvedValue({ id: 3, nombre: "Ana Pérez" } as never);
    pagina();
    fireEvent.change(await screen.findByLabelText(/Nombre completo/), { target: { value: "Ana Pérez" } });
    fireEvent.change(screen.getByLabelText(/Correo institucional/), { target: { value: "ana@x.com" } });
    fireEvent.change(screen.getByLabelText(/Contraseña temporal/), { target: { value: "Temporal1" } });
    fireEvent.click(screen.getByLabelText(/Personal de Producción/));
    const crear = screen.getByText("Crear usuario");
    await act(async () => {
      fireEvent.click(crear);
      fireEvent.click(crear);
    });
    expect(await screen.findByText("LISTA USUARIOS")).toBeTruthy();
    expect(seguridad.crearUsuario).toHaveBeenCalledOnce();
    expect(window.confirm).not.toHaveBeenCalled();
  });
});

describe("Usuarios: contraseña temporal", () => {
  const pagina = () => montar(<UsuariosPage />, "/seguridad/usuarios", ["/seguridad/usuarios"]);

  async function restablecerOperario() {
    pagina();
    await screen.findByText("Operario");
    fireEvent.click(screen.getAllByText("Restablecer contraseña")[0]);
    const restablecer = screen.getByText("Restablecer");
    await act(async () => {
      fireEvent.click(restablecer);
      fireEvent.click(restablecer);
    });
  }

  it("se restablece una sola vez y salir sin copiarla pregunta", async () => {
    await restablecerOperario();
    expect(seguridad.restablecerPassword).toHaveBeenCalledOnce();
    await salirPorMenu();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/no se volverá a mostrar/));
    expect(screen.queryByText("HISTORIAL")).toBeNull();
  });

  it("después de copiarla se sale sin preguntar", async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => undefined) } });
    await restablecerOperario();
    await act(async () => fireEvent.click(screen.getByText("Copiar")));
    await salirPorMenu();
    expect(window.confirm).not.toHaveBeenCalled();
    expect(await screen.findByText("HISTORIAL")).toBeTruthy();
  });
});
