/**
 * ¿Alcanzan los inversores? (Paso 2, con la potencia objetivo.)
 *
 * Revisión del 6 de diciembre: solo lo esencial. El título dice si alcanzan
 * o cuántos faltan, y la relación paneles / inversores va con su cuenta. El
 * porqué del 1,3 (recorte en las horas de más sol) y cómo se calculan los
 * inversores que faltan los explica el equipo, no la pantalla.
 *
 * Revisión del 9 de diciembre: si la relación sale de 1 a 1,3 se marca en
 * rojo como alerta, pero no bloquea: la ingeniería del proyecto decide.
 *
 * Revisión del 13 de diciembre: si hay más inversores iguales de los que
 * hacen falta, el título dice cuántos bastan.
 *
 * 14 de diciembre: el título dice qué pasa con los números del caso, con
 * nuestras palabras, en lugar de "Los inversores alcanzan".
 */
import type { ReactNode } from "react";

import { RELACION_DC_AC_MAXIMA } from "@/utils/inversores";

const numero = (v: number, decimales = 2) => new Intl.NumberFormat("es-EC", { maximumFractionDigits: decimales }).format(v);

export interface DatosResumenInversores {
  /** Paneles con los que se calcula */
  paneles: number;
  /** kWp de esos paneles */
  dcKwp: number;
  /** kW de cada inversor, en orden */
  potenciasKw: number[];
  relacion: number;
  estado: "reserva" | "normal" | "recorte";
  /** Inversores del modelo del inversor 1 que harían falta */
  sugeridos: number;
  /** Paneles que reciben todos los inversores juntos; null si faltan datos eléctricos */
  admitidos: number | null;
}

/** "4 inversores" o "1 inversor". */
const inversores = (n: number) => `${n} ${n === 1 ? "inversor" : "inversores"}`;

function titulo(d: DatosResumenInversores, alcanzan: boolean, sobran: boolean, modelo: number): string {
  const kw = `${numero(modelo, 1)} kW`;
  if (!alcanzan) return `Hacen falta ${inversores(d.sugeridos)} de ${kw}.`;
  if (sobran) return `Con ${inversores(d.sugeridos)} de ${kw} es suficiente.`;
  const n = d.potenciasKw.length;
  const sujeto = n === 1 ? "El inversor cubre" : `Los ${n} inversores cubren`;
  if (d.estado === "reserva") return `${sujeto} la potencia, pero ${n === 1 ? "le" : "les"} sobra capacidad.`;
  return `${sujeto} la potencia de los paneles.`;
}

export function ResumenInversores({ datos: d, accion }: { datos: DatosResumenInversores; accion?: ReactNode }) {
  const totalKw = d.potenciasKw.reduce((s, p) => s + p, 0);
  const iguales = d.potenciasKw.every((p) => p === d.potenciasKw[0]);
  const modelo = d.potenciasKw[0] ?? 0;
  const faltanConexiones = d.admitidos !== null && d.paneles > d.admitidos;
  const alcanzan = d.estado !== "recorte" && !faltanConexiones;
  const fueraDeRango = d.estado !== "normal";
  // Revisión del 13 de diciembre: con más inversores de los necesarios el título lo dice
  const sobran = alcanzan && iguales && d.sugeridos < d.potenciasKw.length;

  const inversoresTexto = iguales
    ? `${d.potenciasKw.length} × ${numero(modelo, 1)} kW = ${numero(totalKw, 1)} kW`
    : `${numero(totalKw, 1)} kW en total`;

  return (
    <div
      aria-label="Resumen de inversores"
      className={[
        "rounded-lg border px-4 py-3 text-sm",
        alcanzan && !fueraDeRango ? "border-green-200 bg-green-50 text-green-900" : "border-amber-300 bg-amber-50 text-amber-900",
      ].join(" ")}
    >
      <p className="font-semibold">{titulo(d, alcanzan, sobran, modelo)}</p>
      <p className="mt-1 text-xs">
        Paneles: {numero(d.dcKwp, 1)} kWp · Inversores: {inversoresTexto}
      </p>
      <p className={fueraDeRango ? "mt-1 text-xs font-semibold text-red-700" : "mt-1 text-xs"} data-fuera-de-rango={fueraDeRango || undefined}>
        Relación paneles / inversores (DC/AC): {numero(d.dcKwp, 1)} ÷ {numero(totalKw, 1)} = {numero(d.relacion, 2)}. Lo normal es
        entre 1 y {numero(RELACION_DC_AC_MAXIMA, 1)}.
      </p>
      {accion}
    </div>
  );
}
