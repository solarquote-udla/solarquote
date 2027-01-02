/**
 * Tipos que reflejan los schemas Pydantic del backend.
 *
 * IMPORTANTE: si cambia un schema en `backend/app/schemas/`, hay que
 * actualizar el tipo correspondiente aquí. TypeScript no lo detecta solo.
 */

/**
 * Espejo de `Permiso` en backend/app/core/permisos.py (RF-11).
 * Cada permiso es una opción del menú; el Dashboard lo ve todo usuario.
 */
export const Permiso = {
  GENERAR_LAYOUT: "generar_layout",
  CARGAR_BOCETO: "cargar_boceto",
  HISTORIAL: "historial",
  DESPACHO: "despacho",
  RECEPCION: "recepcion",
  CLIENTES: "clientes",
  INVERSORES: "inversores",
  PANELES: "paneles",
  MATERIALES: "materiales",
  PRECIOS: "precios",
  PERFILES: "perfiles",
  USUARIOS: "usuarios",
} as const;

export type Permiso = (typeof Permiso)[keyof typeof Permiso];

/** Espejo de `PermisoLeer`: una opción del catálogo */
export interface PermisoCatalogo {
  codigo: Permiso;
  nombre: string;
  grupo: "CÁLCULO" | "OPERACIONES" | "CONFIGURACIÓN";
  descripcion: string;
}

/** Espejo de `PerfilResumen` */
export interface PerfilResumen {
  id: number;
  nombre: string;
  es_sistema: boolean;
  acceso_total: boolean;
}

/** Espejo de `PerfilLeer` */
export interface Perfil extends PerfilResumen {
  descripcion: string | null;
  permisos: Permiso[];
  total_usuarios: number;
}

/** Espejo de `PerfilCrear` / `PerfilActualizar` */
export interface PerfilGuardar {
  nombre?: string;
  descripcion?: string | null;
  permisos?: Permiso[];
}

/** "pendiente": todavía no cambia su contraseña temporal */
export type EstadoUsuario = "activo" | "pendiente" | "inactivo";

/** Espejo de `UsuarioLeer` */
export interface Usuario {
  id: number;
  nombre: string;
  email: string;
  perfil: PerfilResumen;
  activo: boolean;
  debe_cambiar_password: boolean;
  ultimo_acceso: string | null;
  created_at: string;
  estado: EstadoUsuario;
  bloqueado: boolean;
}

/** Espejo de `UsuarioSesion`: el usuario autenticado con sus permisos */
export interface UsuarioSesion extends Usuario {
  permisos: Permiso[];
}

/** Espejo de `UsuarioCrear` */
export interface UsuarioCrear {
  nombre: string;
  email: string;
  password_temporal: string;
  perfil_id: number;
}

/** Espejo de `UsuarioActualizar` */
export interface UsuarioActualizar {
  nombre?: string;
  email?: string;
  perfil_id?: number;
  activo?: boolean;
}

/** Espejo de `CambioPassword` */
export interface CambioPassword {
  password_actual: string;
  password_nueva: string;
}

/** Espejo de `LoginPeticion` */
export interface LoginPeticion {
  email: string;
  password: string;
}

/** Espejo de `Token` */
export interface RespuestaToken {
  access_token: string;
  token_type: string;
  expires_in: number;
  usuario: UsuarioSesion;
}

/** Forma de los errores que devuelve FastAPI (ver app/core/errores.py en el backend) */
export interface ErrorApi {
  detail: string | { msg: string; loc: (string | number)[]; type: string }[];
}

// Clientes

/**
 * Lo que la gestión de proyectos consume de `GET /api/clientes` (RF-12).
 *
 * Es el contrato acordado con el módulo de clientes: solo se leen estos
 * campos. Si RF-12 agrega más, no rompe nada aquí.
 */
export interface ClienteListado {
  id: number;
  nombre: string;
  identificacion: string;
  activo?: boolean;
}

/** Espejo de `TipoIdentificacion` en backend/app/models/cliente.py */
export const TipoIdentificacion = {
  CEDULA: "cedula",
  RUC: "ruc",
  PASAPORTE: "pasaporte",
} as const;

export type TipoIdentificacion = (typeof TipoIdentificacion)[keyof typeof TipoIdentificacion];

export const ETIQUETAS_TIPO_IDENTIFICACION: Record<TipoIdentificacion, string> = {
  [TipoIdentificacion.CEDULA]: "Cédula",
  [TipoIdentificacion.RUC]: "RUC",
  [TipoIdentificacion.PASAPORTE]: "Pasaporte",
};

/** Espejo de `ClienteLeer` (backend/app/schemas/cliente.py). Ver CONTRATO-CLIENTES.md */
export interface Cliente {
  id: number;
  nombre: string;
  tipo_identificacion: TipoIdentificacion;
  identificacion: string;
  email: string | null;
  telefono: string | null;
  direccion: string | null;
  activo: boolean;
  /** Calculado con un COUNT en el backend */
  total_proyectos: number;
  created_at: string;
  updated_at: string;
}

/** Espejo de `ClienteCrear` */
export interface ClienteCrear {
  nombre: string;
  tipo_identificacion: TipoIdentificacion;
  identificacion: string;
  /** Obligatorio: lo necesita el botón "Enviar cotización" */
  email: string;
  /** Obligatorio: lo necesita el botón "Enviar cotización" */
  telefono: string;
  direccion: string | null;
}

/** Espejo de `ClienteActualizar`: PATCH parcial, más la reactivación */
export type ClienteActualizar = Partial<ClienteCrear> & { activo?: boolean };

/** Espejo de `ClienteResumen` (backend/app/schemas/proyecto.py) */
export interface ClienteResumen {
  id: number;
  nombre: string;
  identificacion: string;
}

// Materiales y precios (RF-09)

/** Espejo de `MaterialLeer` (backend/app/schemas/material.py) */
export interface Material {
  id: number;
  codigo: string;
  nombre: string;
  unidad: string;
  activo: boolean;
  /** null si el material todavía no tiene un precio registrado */
  precio_vigente: string | null;
  vigente_desde: string | null;
}

/** Espejo de `PrecioMaterialLeer`: una fila del historial de un material */
export interface PrecioMaterial {
  id: number;
  precio: string;
  vigente_desde: string;
  /** null mientras este precio siga vigente */
  vigente_hasta: string | null;
  created_at: string;
}

// Catálogo de inversores (RF-08)
// No confundir con `Inversor` (snapshot que guarda ConfiguracionEquipo,
// más abajo): este es el catálogo administrable en Configuración.

/** Espejo de `InversorLeer` (backend/app/schemas/inversor.py) */
export interface InversorCatalogo {
  id: number;
  marca: string;
  modelo: string;
  potencia_kw: number;
  vmax_v: number | null;
  vmin_v: number | null;
  mppts: number | null;
  strings_por_mppt: number | null;
  activo: boolean;
}

/** Espejo de `PanelCatalogoLeer` (backend/app/schemas/panel_catalogo.py) */
export interface PanelCatalogo {
  id: number;
  marca: string;
  modelo: string;
  potencia_wp: number;
  largo_mm: number;
  ancho_mm: number;
  voc_v: number;
  vmp_v: number;
  activo: boolean;
}

// Proyectos

/** Espejo de `EstadoProyecto` en backend/app/models/proyecto.py */
export const EstadoProyecto = {
  BORRADOR: "borrador",
  EN_DISENO: "en_diseno",
  DISENADO: "disenado",
  COTIZADO: "cotizado",
} as const;

export type EstadoProyecto = (typeof EstadoProyecto)[keyof typeof EstadoProyecto];

export const ETIQUETAS_ESTADO_PROYECTO: Record<EstadoProyecto, string> = {
  [EstadoProyecto.BORRADOR]: "Borrador",
  [EstadoProyecto.EN_DISENO]: "En diseño",
  [EstadoProyecto.DISENADO]: "Diseñado",
  [EstadoProyecto.COTIZADO]: "Cotizado",
};

/** Espejo de `ProyectoLeer` */
export interface Proyecto {
  id: number;
  nombre: string;
  cliente: ClienteResumen;
  ubicacion: string | null;
  latitud: number | null;
  longitud: number | null;
  estado: EstadoProyecto;
  notas: string | null;
  tiene_terreno: boolean;
  /** Panel e inversor guardados (RF-02) */
  tiene_equipo: boolean;
  /** Layout generado (RF-03) */
  tiene_layout: boolean;
  /** Boceto del cliente cargado (RF-04): se retoma en su confirmación */
  tiene_boceto: boolean;
  /** Cotización emitida al confirmar el layout (RF-05); null si aún no se cotizó */
  cotizacion_id: number | null;
  numero_proforma: string | null;
  /** Su cotización se canceló */
  cancelado?: boolean;
  created_at: string;
  updated_at: string;
}

/** Espejo de `ProyectoCrear` */
export interface ProyectoCrear {
  nombre: string;
  cliente_id: number;
  ubicacion: string | null;
  latitud: number | null;
  longitud: number | null;
  notas: string | null;
}

/**
 * Espejo de `ProyectoActualizar` (PATCH parcial). Omitir un campo lo deja
 * igual; enviarlo en null lo borra. Cliente y estado no se editan.
 */
export interface ProyectoActualizar {
  nombre?: string;
  ubicacion?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  notas?: string | null;
}

// Terreno (Módulo 1: RF-01)

/** Un vértice [x, y] en metros, relativo al origen local del terreno. */
export type Punto = [number, number];

/** Espejo de `TipoCamino` en backend/app/models/terreno.py */
export const TipoCamino = {
  ACCESO: "acceso",
  INTERNO: "interno",
  MANTENIMIENTO: "mantenimiento",
} as const;

export type TipoCamino = (typeof TipoCamino)[keyof typeof TipoCamino];

export const ETIQUETAS_TIPO_CAMINO: Record<TipoCamino, string> = {
  [TipoCamino.ACCESO]: "Acceso",
  [TipoCamino.INTERNO]: "Interno",
  [TipoCamino.MANTENIMIENTO]: "Mantenimiento",
};

/** Qué hace el layout con cada tipo de camino (calculo_layout.py, revisión del 30 de noviembre). */
export const AYUDA_TIPO_CAMINO: Record<TipoCamino, string> = {
  [TipoCamino.ACCESO]: "Entrada desde la calle: los bloques lo esquivan.",
  [TipoCamino.INTERNO]: "Circulación dentro de la planta: los bloques se pegan a sus dos lados.",
  [TipoCamino.MANTENIMIENTO]: "Paso para limpieza y revisión: los bloques se pegan a sus dos lados.",
};

/** Espejo de `CaminoCrear` */
export interface CaminoCrear {
  nombre: string | null;
  tipo: TipoCamino;
  vertices: Punto[];
}

/** Espejo de `CaminoLeer` */
export interface Camino extends CaminoCrear {
  id: number;
  terreno_id: number;
  created_at: string;
}

/** Espejo de `AreasTerreno`. Metros cuadrados. */
export interface AreasTerreno {
  area_bruta: number;
  area_caminos: number;
  area_util: number;
}

/** Espejo de `TerrenoLeer` */
export interface Terreno {
  id: number;
  proyecto_id: number;
  vertices: Punto[];
  orientacion_norte: number | null;
  notas: string | null;
  caminos: Camino[];
  areas: AreasTerreno;
  created_at: string;
  updated_at: string;
}

/** Espejo de `TerrenoCrear` */
export interface TerrenoCrear {
  vertices: Punto[];
  orientacion_norte: number | null;
  notas: string | null;
  caminos: CaminoCrear[];
}

/** Espejo de `TerrenoActualizar`. Todo opcional: PATCH parcial. */
export interface TerrenoActualizar {
  vertices?: Punto[];
  orientacion_norte?: number | null;
  notas?: string | null;
}

// Equipo (Módulo 1: RF-02)

/** Espejo de `Panel` (backend/app/schemas/equipo.py). Valores en STC. */
export interface Panel {
  marca: string;
  modelo: string;
  potencia_wp: number;
  largo_mm: number;
  ancho_mm: number;
  voc_v: number;
  vmp_v: number;
}

/** Espejo de `Inversor`. Los datos eléctricos son opcionales. */
export interface Inversor {
  marca: string;
  modelo: string;
  potencia_kw: number;
  vmax_v: number | null;
  vmin_v: number | null;
  mppts: number | null;
  strings_por_mppt: number | null;
}

/** Espejo de `MAX_INVERSORES` (backend/app/schemas/equipo.py) */
export const MAX_INVERSORES = 50;

/** Espejo de `ConfiguracionEquipoGuardar` */
export interface ConfiguracionEquipoGuardar {
  panel: Panel;
  angulo_montaje: number;
  /** En orden: el primero es el Inversor 1 */
  inversores: Inversor[];
  /** Potencia que pide el cliente; con ella se analizan los inversores y el terreno */
  potencia_objetivo_kwp: number | null;
}

/** Espejo de `LimitesStringLeer` */
export interface LimitesString {
  paneles_min: number;
  paneles_max: number;
  compatible: boolean;
  motivo: string | null;
}

/** Espejo de `AnalisisInversoresLeer`: relación DC/AC, entradas y sugerencia (referencia, nunca bloquea) */
export interface AnalisisInversores {
  paneles: number;
  potencia_dc_kwp: number;
  potencia_ac_kw: number;
  /** kWp de paneles ÷ kW de inversores */
  relacion_dc_ac: number;
  /** reserva (DC/AC < 1), normal o recorte (DC/AC > relacion_maxima) */
  estado: "reserva" | "normal" | "recorte";
  relacion_maxima: number;
  /** MPPT × strings por MPPT × paneles por string, sumado; null si faltan datos */
  paneles_admitidos: number | null;
  sugeridos: number;
  cuenta: string;
  mensajes: string[];
}

/** Espejo de `OcupacionLeer`: si los paneles de la potencia objetivo caben en el terreno */
export interface Ocupacion {
  paneles: number;
  area_paneles_m2: number;
  area_terreno_m2: number;
  porcentaje: number;
  cabe: boolean;
  maximo_paneles: number;
  mensaje: string | null;
}

/** Espejo de `CalculosEquipo` */
export interface CalculosEquipo {
  area_panel_m2: number;
  /** Uno por inversor, en el mismo orden; null si le faltan los voltajes */
  strings: (LimitesString | null)[];
  inversores: AnalisisInversores | null;
  ocupacion: Ocupacion | null;
  advertencias: string[];
}

/** Espejo de `ConfiguracionEquipoLeer` */
export interface ConfiguracionEquipo extends ConfiguracionEquipoGuardar {
  proyecto_id: number;
  calculos: CalculosEquipo;
  created_at: string;
  updated_at: string;
}

/** Espejo de `PanelReferenciaLeer` */
export interface PanelReferencia extends Panel {
  clave: string;
  fuente: string;
}

// Layout (Módulo 1: RF-03)

/** Espejo de `LayoutGenerar` (backend/app/schemas/layout.py) */
/** Orientación de los bloques del layout (RF-03). */
export type Orientacion = "norte" | "terreno";

export interface LayoutGenerar {
  /** L: paneles en la dirección de la pendiente. Siempre par. */
  paneles_largo: number;
  /** Separación entre franjas de bloques, en metros */
  pasillo_este_oeste_m: number;
  /** Separación entre bloques de una misma franja, en metros */
  pasillo_norte_sur_m: number;
  /** Cada cuántas franjas va el pasillo de inversores, más ancho. Null = ninguno. */
  pasillo_inversores_cada?: number | null;
  /** Ancho del pasillo de inversores, en metros */
  pasillo_inversores_m?: number;
  /** 0.2 = ±20 % respecto al bloque compacto A = 3 × L. Sin valor, el del backend (la pantalla ya no lo pide). */
  tolerancia_proporcion?: number;
  capacidad_deseada_kwp: number | null;
  /** A mínimo de los bloques cortos (SQ-170). 1 = sin mínimo. */
  paneles_ancho_minimo: number;
  /** A del bloque. Null = bloque compacto (A = 3 × L). */
  paneles_ancho: number | null;
  /** Separación entre paneles a lo largo (entre filas de la pendiente), en metros. Sin valor, 6 cm (backend). */
  separacion_paneles_largo_m?: number;
  /** Separación entre paneles a lo ancho (clamp intermedio), en metros. Sin valor, 2 cm (backend). */
  separacion_paneles_ancho_m?: number;
  /** norte: filas de norte a sur. terreno: alineados con el lado del terreno que más paneles ubica. */
  /** "mejor": la que más paneles ubica (la que manda la pantalla desde el 6 de diciembre); el layout guarda la que se usó */
  orientacion_bloques?: Orientacion | "mejor";
}

/** Espejo de `BloqueLeer`. Vértices en metros, coordenadas del terreno. */
export interface BloqueLayout {
  vertices: Punto[];
  paneles_largo: number;
  paneles_ancho: number;
  paneles: number;
  proporcion: number;
  en_proporcion: boolean;
  tipo: string;
  /** Inversor al que va conectado: 0 = Inversor 1 */
  inversor: number;
}

/** Espejo de `TipoBloqueLeer`: notación "Bloque A × N" */
export interface TipoBloque {
  tipo: string;
  paneles_largo: number;
  paneles_ancho: number;
  repeticiones: number;
  paneles: number;
  proporcion: number;
  en_proporcion: boolean;
}

/** Espejo de `CapacidadLeer` */
export interface CapacidadLayout {
  deseada_kwp: number;
  paneles_necesarios: number;
  cabe: boolean;
  maxima_kwp: number;
  instalada_kwp: number;
  remanente_kwp: number;
}

/**
 * Espejo de `InversorLayoutLeer`: un inversor con sus bloques y strings.
 * Los campos eléctricos son nulos cuando faltan datos del inversor.
 */
export interface InversorLayout {
  /** 1 = Inversor 1 */
  numero: number;
  marca: string;
  modelo: string;
  potencia_kw: number;
  bloques: number;
  paneles: number;
  potencia_kwp: number;
  relacion_dc_ac: number | null;
  paneles_por_string_min: number | null;
  paneles_por_string_max: number | null;
  paneles_por_string: number | null;
  strings: number | null;
  paneles_sin_string: number | null;
  strings_por_mppt: number | null;
  compatible: boolean | null;
  motivo: string | null;
}

/** Un tramo de la forma de pago (ej. "Anticipo", 40%), al editarlo */
export interface TramoPago {
  nombre: string;
  porcentaje: number;
}

/** Espejo de `TramoPagoLeer`: un tramo ya persistido, tal como se leyó */
export interface TramoPagoLeer {
  nombre: string;
  porcentaje: string;
}

/**
 * Espejo de `CondicionesProforma`: condiciones comerciales editables por
 * cotización (SQ-213). Lo que no se manda usa el valor de settings, como
 * antes de este campo. El precio por Wp no está acá: se calcula solo
 * (subtotal ÷ potencia), no se edita.
 */
export interface CondicionesProforma {
  plazo_dias?: number;
  validez_dias?: number;
  garantia_anios?: number;
  /** Depende del lugar de entrega (Ibarra o en sitio); a veces es 0. Pantalla: Joseph. */
  logistica_monto?: number;
  /** Deben sumar 100. Las proformas reales varían cuántos tramos tienen. */
  pagos?: TramoPago[];
}

/** Espejo de `ConfirmarLayout`: confirmación explícita del diseño (RF-05) */
export interface ConfirmarLayout {
  /** Acepta bajo su responsabilidad los bloques fuera de proporción */
  acepta_fuera_de_proporcion: boolean;
  condiciones?: CondicionesProforma;
}

/** Espejo de `CotizacionEmitidaLeer` */
export interface CotizacionEmitida {
  id: number;
  numero_proforma: string | null;
  total: string | null;
}

/** Espejo de `LayoutLeer` */
export interface Layout {
  proyecto_id: number;
  parametros: LayoutGenerar;
  bloques: BloqueLayout[];
  tipos: TipoBloque[];
  total_paneles: number;
  potencia_kwp: number;
  paneles_ancho_ideal: number;
  largo_bloque_m: number;
  ancho_bloque_m: number;
  separacion_este_oeste_m: number;
  separacion_norte_sur_m: number;
  area_util_m2: number;
  area_ocupada_m2: number;
  capacidad: CapacidadLayout | null;
  inversores: InversorLayout[];
  /** Regla de HEXtructure: ~400 paneles por inversor */
  /** Con el modelo del inversor 1, por potencia y por entradas (ver analisis_inversores) */
  inversores_sugeridos: number;
  analisis_inversores?: AnalisisInversores | null;
  /** Algún inversor queda fuera de DC/AC 1 a 1,3 por cómo cayeron los bloques */
  aviso_reparto?: string | null;
  advertencias: string[];
  /** Giro de los bloques usado al generar (el norte, o el giro que los alinea con el terreno); la edición arma los bloques con este ángulo */
  angulo_norte: number;
  /** Paneles que entran siguiendo el norte y alineados al terreno, para sugerir la mejor */
  paneles_por_orientacion?: { norte: number; terreno: number } | null;
  /** Lado menor del panel, en metros */
  lado_menor_m: number;
  /** El bloque mide A · lado_menor_m + (A − 1) · separacion_paneles_ancho_m */
  separacion_paneles_ancho_m: number;
  /** El bloque completo cumple A = 3 × L dentro de la tolerancia */
  bloque_compacto: boolean;
  /** Cambios hechos a mano desde la última generación (SQ-64) */
  ediciones_manuales: number;
  /** Terreno, caminos o equipo cambiaron después de generar */
  desactualizado: boolean;
  created_at: string;
  updated_at: string;
}

// Cotizaciones (RF-10 y RF-13)

/** Espejo de `EstadoCotizacion` en backend/app/models/cotizacion.py */
export const EstadoCotizacion = {
  COTIZADA: "cotizada",
  DESPACHADA: "despachada",
  RECIBIDA: "recibida",
  INSTALADA: "instalada",
} as const;

export type EstadoCotizacion = (typeof EstadoCotizacion)[keyof typeof EstadoCotizacion];

export const ETIQUETAS_ESTADO_COTIZACION: Record<EstadoCotizacion, string> = {
  [EstadoCotizacion.COTIZADA]: "Cotizada",
  [EstadoCotizacion.DESPACHADA]: "Despachada",
  [EstadoCotizacion.RECIBIDA]: "Recibida",
  [EstadoCotizacion.INSTALADA]: "Instalada",
};

/** Espejo de `CotizacionResumenLeer`: una fila del historial */
export interface CotizacionResumen {
  id: number;
  numero_proforma: string | null;
  estado: EstadoCotizacion;
  /** Fecha en que se canceló; `estado` conserva la etapa a la que llegó */
  cancelada_at?: string | null;
  cliente_nombre: string;
  proyecto_id: number | null;
  proyecto_nombre: string | null;
  total: string | null;
  created_at: string;
}

/** Espejo de `CotizacionesPaginaLeer` */
export interface CotizacionesPagina {
  resultados: CotizacionResumen[];
  total: number;
  pagina: number;
  por_pagina: number;
  total_paginas: number;
}

/** Espejo de `ItemCotizacionLeer` */
export interface ItemCotizacion {
  paneles_largo: number;
  paneles_ancho: number;
  bloques: number;
}

/** Espejo de `MaterialCotizadoLeer`: tal como se emitió, no el catálogo actual */
export interface MaterialCotizado {
  material_id: number;
  codigo: string;
  nombre: string;
  unidad: string;
  cantidad: number;
  /** Lo que dio la fórmula (o el cargo fijo, como LOG); null si se agregó a mano */
  cantidad_calculada?: number | null;
  precio_unitario: string;
}

/** Espejo de `CotizacionDetalleLeer` */
export interface CotizacionDetalle {
  id: number;
  numero_proforma: string | null;
  estado: EstadoCotizacion;
  /** null mientras no se haya enviado al cliente: hasta entonces se puede corregir */
  enviada_at?: string | null;
  /** Cancelada: queda en el historial, pero ya no se envía, corrige ni despacha */
  cancelada_at?: string | null;

  cliente_id: number | null;
  cliente_nombre: string;
  cliente_email: string | null;
  cliente_telefono: string | null;

  proyecto_id: number | null;
  proyecto_nombre: string | null;

  subtotal: string | null;
  iva_porcentaje: string | null;
  iva_monto: string | null;
  total: string | null;

  /** Condiciones de la proforma, editables por cotización (SQ-213). Vacío/null en cotizaciones de antes de este campo. */
  plazo_dias: number | null;
  validez_dias: number | null;
  garantia_anios: number | null;
  pagos: TramoPagoLeer[];
  /** Calculado (subtotal ÷ potencia), no editable */
  precio_wp: string | null;

  created_at: string;
  updated_at: string;

  items: ItemCotizacion[];
  materiales: MaterialCotizado[];
}

/** Espejo de `EnlaceWhatsappLeer`: lo que hace falta para abrir WhatsApp con la proforma */
export interface EnlaceWhatsapp {
  enlace: string;
  /** Hasta cuándo funciona el enlace: la vigencia de la proforma */
  vence: string;
  mensaje: string;
  /** Solo dígitos, con el código de país; null si no se reconoce: WhatsApp pide elegir el chat */
  telefono: string | null;
  whatsapp_url: string;
  cotizacion: CotizacionDetalle;
}

export interface CotizacionesPorPeriodo {
  periodo: string; // "AAAA-MM", en hora de Ecuador
  cantidad: number;
  total: string;
}

export interface CotizacionesPorEstado {
  estado: EstadoCotizacion;
  cantidad: number;
}

export interface ClienteFrecuente {
  cliente_nombre: string;
  cantidad: number;
}

export interface MaterialConsumido {
  material_id: number;
  codigo: string;
  nombre: string;
  cantidad: number;
}

export interface ResumenTablero {
  total_cotizaciones: number;
  monto_total: string;
  paneles_cotizados: number;
  potencia_total_kwp: string;
  /** Bocetos del cliente cargados en el período (RF-04) */
  bocetos_procesados: number;
  /** Lotes despachados y recibidos en el período (RF-14 y RF-15) */
  lotes_despachados: number;
  lotes_recibidos: number;
}

export interface Tablero {
  resumen: ResumenTablero;
  cotizaciones_por_periodo: CotizacionesPorPeriodo[];
  cotizaciones_por_estado: CotizacionesPorEstado[];
  clientes_frecuentes: ClienteFrecuente[];
  materiales_mas_consumidos: MaterialConsumido[];
}

// Boceto del cliente (Módulo 2: RF-04 y RF-05)

export type FormatoBoceto = "pdf" | "png" | "jpg" | "dxf" | "dwg";
export type OrientacionBloque = "vertical" | "horizontal";

/** Espejo de `BloqueBocetoEditar`: un tipo de bloque como lo deja el Gerente */
export interface BloqueBocetoEditar {
  etiqueta: string | null;
  /** L: paneles en el largo; par */
  paneles_largo: number;
  /** A: paneles a lo largo de la fila */
  paneles_ancho: number;
  /** B: bloques iguales */
  repeticiones: number;
  orientacion: OrientacionBloque;
}

/** Espejo de `BloqueBocetoLeer` */
export interface BloqueBoceto extends BloqueBocetoEditar {
  /** Confianza de la IA entre 0 y 1; null si vino de un DXF o se corrigió a mano */
  confianza: number | null;
  paneles: number;
  proporcion: number;
  en_proporcion: boolean;
}

/** Espejo de `BloqueDibujadoLeer`: un bloque como está en el plano de AutoCAD */
export interface BloqueDibujado {
  /** Letra del tipo con que se leyó del plano */
  tipo: string;
  paneles_largo: number;
  paneles_ancho: number;
  /** Las cuatro esquinas en metros, en el sistema del plano (Y hacia arriba) */
  vertices: [number, number][];
}

/** Espejo de `BocetoLeer` */
export interface Boceto {
  proyecto_id: number;
  nombre_archivo: string;
  formato: FormatoBoceto;
  tamano_bytes: number;
  /** "dxf" y "pdf": lectura directa de la geometría (DXF o PDF de CAD); "ia": Claude */
  metodo: "dxf" | "pdf" | "ia";
  advertencias: string[];
  bloques: BloqueBoceto[];
  total_paneles: number;
  /** Solo si el boceto tiene panel propio o el proyecto tiene panel configurado */
  potencia_kwp: number | null;
  panel: {
    largo_mm: number;
    ancho_mm: number;
    potencia_wp: number | null;
    /** El panel del catálogo elegido para el boceto (solo con origen "boceto") */
    panel_id?: number | null;
    /** "boceto": panel propio, elegido del catálogo sin pasar por el equipo */
    origen: "boceto" | "equipo" | "referencia";
  };
  tolerancia_proporcion: number;
  ediciones_manuales: number;
  /** Bloques escalonados que se cotizan como una sola estructura, por línea de soporte (24 de diciembre) */
  bloques_escalonados?: number;
  /** Solo en planos de AutoCAD leídos con el dibujo; null en imágenes, PDF y bocetos anteriores */
  dibujo?: BloqueDibujado[] | null;
  created_at: string;
  updated_at: string;
}

// Validación de materiales (RF-14, RF-15 y RF-16)

/** Espejo de `EstadoItemRecepcion` en backend/app/schemas/validacion.py */
export type EstadoItemRecepcion = "ok" | "diferencia" | "pendiente";

export const ETIQUETAS_ESTADO_ITEM: Record<EstadoItemRecepcion, string> = {
  ok: "OK",
  diferencia: "Diferencia",
  pendiente: "Pendiente",
};

/** Fila de las listas de cotizaciones por despachar o por recibir */
export interface CotizacionAValidar {
  cotizacion_id: number;
  numero_proforma: string | null;
  cliente_nombre: string;
  proyecto_nombre: string | null;
  estado: EstadoCotizacion;
  created_at: string;
  /** La del último despacho */
  fecha_despacho: string | null;
  /** Ya se despachó una parte y queda material por enviar */
  falta_despachar: boolean;
}

export interface MaterialAValidar {
  material_id: number;
  codigo: string;
  nombre: string;
  unidad: string;
  /** Cantidad cotizada */
  cantidad: number;
  /** Sale de planta (todo menos la logística) */
  se_despacha: boolean;
  /** La IA lo cuenta en las fotos (las varillas) */
  se_cuenta: boolean;
  /** Se revisa en la recepción (todo menos la logística) */
  se_recibe: boolean;
  /** Suma de todos los despachos */
  despachada: number;
  /** Cotizada − despachada, sin bajar de cero */
  falta_despachar: number;
  /** Suma de todas las recepciones */
  recibida: number;
  /** Despachada − recibida, sin bajar de cero */
  por_recibir: number;
  /** Se recibió todo: ni falta despachar ni falta recibir */
  completo: boolean;
}

export interface FotoValidacion {
  id: number;
  nombre_archivo: string;
  material_id: number | null;
  conteo_ia: number | null;
}

export interface ItemDespacho {
  material_id: number;
  codigo: string;
  nombre: string;
  cantidad_cotizada: number;
  /** Lo que ya había salido en los despachos anteriores */
  cantidad_previa: number;
  cantidad_despachada: number;
  conteo_ia: number | null;
  diferencia: number;
}

export interface Despacho {
  numero: number;
  /** Encargado de empaque y calidad: el usuario que registró el despacho */
  encargado: string;
  destino: string;
  justificacion: string | null;
  registrado_por: string;
  created_at: string;
  items: ItemDespacho[];
  fotos: FotoValidacion[];
  con_diferencias: boolean;
}

export interface ItemRecepcion {
  material_id: number;
  codigo: string;
  nombre: string;
  cantidad_esperada: number;
  cantidad_recibida: number | null;
  estado: EstadoItemRecepcion;
  observacion: string | null;
  diferencia: number | null;
}

export interface Recepcion {
  numero: number;
  recibido_por: string;
  observaciones: string | null;
  registrado_por: string;
  created_at: string;
  items: ItemRecepcion[];
  fotos: FotoValidacion[];
  /** Foto de la guía de remisión firmada por quien recibe */
  guia: FotoValidacion | null;
  revisados: number;
  diferencias: number;
  pendientes: number;
}

/** Un punto de la línea de tiempo de la propuesta (RF-16) */
export interface EventoEstado {
  estado: EstadoCotizacion;
  alcanzado: boolean;
  fecha: string | null;
  responsable: string | null;
}

/** Espejo de `ValidacionLeer` */
export interface Validacion {
  cotizacion_id: number;
  numero_proforma: string | null;
  cliente_nombre: string;
  proyecto_nombre: string | null;
  estado: EstadoCotizacion;
  cancelada_at?: string | null;
  created_at: string;
  materiales: MaterialAValidar[];
  /** En orden; el segundo y los siguientes completan lo que faltó */
  despachos: Despacho[];
  /** En orden; la segunda y las siguientes traen lo que faltó */
  recepciones: Recepcion[];
  linea_tiempo: EventoEstado[];
  /** Dirección del proyecto, para el destino del despacho */
  destino_sugerido: string | null;
}

export interface DespachoCrear {
  /** El que sigue: si el backend ya tiene ese número, la confirmación está repetida */
  numero: number;
  destino: string;
  justificacion: string | null;
  items: { material_id: number; cantidad_despachada: number; conteo_ia: number | null }[];
  /** Una por foto enviada, en el mismo orden */
  fotos: { material_id: number; conteo_ia: number | null }[];
}

export interface RecepcionCrear {
  /** La que sigue: si el backend ya tiene ese número, la confirmación está repetida */
  numero: number;
  recibido_por: string;
  observaciones: string | null;
  items: {
    material_id: number;
    /** Nula si no se revisó. Si queda OK o pendiente lo decide el backend */
    cantidad_recibida: number | null;
    observacion: string | null;
  }[];
}

/** Lo que contó la IA en una foto: una estimación que el operario revisa */
export interface ConteoVarillas {
  cantidad: number;
  confianza: number;
  advertencias: string[];
}
