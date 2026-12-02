/**
 * Avisos emergentes (revisión del 25 de noviembre: la franja roja arriba
 * de la pantalla se veía mal y se perdía al bajar).
 *
 * Los avisos viven en un almacén del módulo, así cualquier pantalla los
 * muestra sin pasar props, y ContenedorAvisos los dibuja en la esquina.
 * Cada pantalla es "dueña" de los suyos: un error nuevo reemplaza al
 * anterior de la misma pantalla y, al salir de ella, se quitan.
 *
 * Los errores se quedan hasta cerrarlos; los avisos de que algo salió bien
 * se cierran solos.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

export type TipoAviso = "error" | "exito" | "aviso";

export interface Aviso {
  id: number;
  tipo: TipoAviso;
  texto: string;
  dueno: number;
}

/** Segundos que se ve cada tipo antes de cerrarse solo; null = hasta cerrarlo. */
export const DURACION_SEGUNDOS: Record<TipoAviso, number | null> = { error: null, exito: 4, aviso: 10 };

let avisos: Aviso[] = [];
let siguienteId = 1;
let siguienteDueno = 1;
const oyentes = new Set<() => void>();

function publicar(nuevos: Aviso[]) {
  avisos = nuevos;
  for (const oyente of oyentes) oyente();
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

export function cerrarAviso(id: number) {
  if (avisos.some((a) => a.id === id)) publicar(avisos.filter((a) => a.id !== id));
}

/**
 * Muestra un aviso. Error y éxito se reemplazan entre sí (la pantalla
 * muestra el resultado de su última acción); los avisos ámbar conviven.
 */
export function mostrarAviso(tipo: TipoAviso, texto: string, dueno = 0): number {
  const reemplaza = (a: Aviso) =>
    a.dueno === dueno && (tipo === "aviso" ? a.tipo === "aviso" : a.tipo !== "aviso");
  const id = siguienteId++;
  publicar([...avisos.filter((a) => !reemplaza(a)), { id, tipo, texto, dueno }]);
  const segundos = DURACION_SEGUNDOS[tipo];
  if (segundos !== null) setTimeout(() => cerrarAviso(id), segundos * 1000);
  return id;
}

function quitarDe(dueno: number, tipo?: TipoAviso) {
  const quedan = avisos.filter((a) => a.dueno !== dueno || (tipo !== undefined && a.tipo !== tipo));
  if (quedan.length !== avisos.length) publicar(quedan);
}

/** Lista actual de avisos, para ContenedorAvisos. */
export function useListaAvisos(): Aviso[] {
  return useSyncExternalStore(suscribir, () => avisos);
}

export interface Avisos {
  /** Muestra el error, o quita el de esta pantalla con null. */
  error: (texto: string | null) => void;
  /** Muestra que algo salió bien, o lo quita con null. */
  exito: (texto: string | null) => void;
  /** Aviso ámbar: algo para tener en cuenta, sin ser un error. */
  aviso: (texto: string | null) => void;
  /** Quita todos los avisos de esta pantalla. */
  limpiar: () => void;
}

/** Avisos de una pantalla. Al desmontarse, los suyos desaparecen. */
export function useAvisos(): Avisos {
  const [dueno] = useState(() => siguienteDueno++);
  useEffect(() => () => quitarDe(dueno), [dueno]);
  return useMemo(() => {
    const setter = (tipo: TipoAviso) => (texto: string | null) => {
      if (texto) mostrarAviso(tipo, texto, dueno);
      else quitarDe(dueno, tipo);
    };
    return { error: setter("error"), exito: setter("exito"), aviso: setter("aviso"), limpiar: () => quitarDe(dueno) };
  }, [dueno]);
}
