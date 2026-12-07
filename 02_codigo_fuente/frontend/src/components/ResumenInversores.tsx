/**
 * ¿Alcanzan los inversores? Lo mismo en el Paso 2 (con la potencia
 * objetivo) y en el Paso 3 (con los paneles que entraron en el layout).
 *
 * Revisión del 5 de diciembre: una frase que dice si alcanzan o cuántos
 * faltan, la relación DC/AC con su cuenta y, si faltan, solo el motivo que
 * decide (potencia o conexiones), con palabras sencillas: "entradas" en vez
 * de MPPT y "cadenas" en vez de strings.
 */
import type { ReactNode } from "react";

import { RELACION_DC_AC_MAXIMA } from "@/utils/inversores";

const numero = (v: number, decimales = 2) => new Intl.NumberFormat("es-EC", { maximumFractionDigits: decimales }).format(v);

export interface DatosResumenInversores {
  /** Paneles con los que se calcula (potencia objetivo o layout) */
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
  /** Paneles que recibe un inversor del modelo 1 y su desglose, si se conocen */
  admiteModelo?: number | null;
  desglose?: { entradas: number; cadenas: number; paneles: number } | null;
  maxima?: number;
}

/** El motivo que pide más inversores: potencia, o conexiones si se conocen y piden más. */
function motivo(d: DatosResumenInversores): "potencia" | "conexiones" {
  // Sin el dato por inversor: si la potencia alcanza, lo que falta son conexiones
  if (!d.admiteModelo) return d.estado !== "recorte" && d.admitidos !== null && d.paneles > d.admitidos ? "conexiones" : "potencia";
  const modelo = d.potenciasKw[0] ?? 0;
  const maxima = d.maxima ?? RELACION_DC_AC_MAXIMA;
  const porPotencia = Math.ceil(d.dcKwp / (modelo * maxima) - 1e-9);
  const porConexiones = d.admiteModelo ? Math.ceil(d.paneles / d.admiteModelo - 1e-9) : 0;
  return porConexiones > porPotencia ? "conexiones" : "potencia";
}

export function ResumenInversores({ datos: d, accion, nota }: { datos: DatosResumenInversores; accion?: ReactNode; nota?: ReactNode }) {
  const maxima = d.maxima ?? RELACION_DC_AC_MAXIMA;
  const totalKw = d.potenciasKw.reduce((s, p) => s + p, 0);
  const iguales = d.potenciasKw.every((p) => p === d.potenciasKw[0]);
  const modelo = d.potenciasKw[0] ?? 0;
  const faltanConexiones = d.admitidos !== null && d.paneles > d.admitidos;
  const alcanzan = d.estado !== "recorte" && !faltanConexiones;
  const porQue = motivo(d);

  const inversoresTexto = iguales
    ? `${d.potenciasKw.length} × ${numero(modelo, 1)} kW = ${numero(totalKw, 1)} kW`
    : `${numero(totalKw, 1)} kW en total`;

  return (
    <div
      aria-label="Resumen de inversores"
      className={[
        "rounded-lg border px-4 py-3 text-sm",
        alcanzan ? "border-green-200 bg-green-50 text-green-900" : "border-amber-300 bg-amber-50 text-amber-900",
      ].join(" ")}
    >
      <p className="font-semibold">
        {alcanzan ? "Los inversores alcanzan" : `Faltan inversores: se necesitan ${d.sugeridos} de ${numero(modelo, 1)} kW`}
      </p>
      <p className="mt-1 text-xs">
        Paneles: {numero(d.dcKwp, 1)} kWp · Inversores: {inversoresTexto}
      </p>
      <p className="mt-1 text-xs">
        Relación paneles / inversores (DC/AC): {numero(d.dcKwp, 1)} ÷ {numero(totalKw, 1)} = {numero(d.relacion, 2)}.{" "}
        {d.estado === "recorte"
          ? `Lo normal es hasta ${numero(maxima, 1)}; si es mayor, en las horas de más sol se pierde energía.`
          : `Lo normal es entre 1 y ${numero(maxima, 1)}.`}
      </p>
      {alcanzan && (
        <p className="mt-1 text-xs">
          {d.estado === "reserva"
            ? "Los inversores tienen más capacidad de la necesaria: no se pierde energía."
            : "Está dentro de lo normal: los paneles casi nunca dan su potencia máxima, por eso se ponen algo más de kWp que de kW."}
        </p>
      )}
      {!alcanzan && porQue === "potencia" && (
        <p className="mt-2 text-xs">
          Por potencia: {numero(d.dcKwp, 1)} kWp ÷ ({numero(modelo, 1)} kW × {numero(maxima, 1)}) ={" "}
          {numero(d.dcKwp / (modelo * maxima), 1)}, se redondea a {d.sugeridos}.
        </p>
      )}
      {!alcanzan && porQue === "conexiones" && !d.admiteModelo && (
        <p className="mt-2 text-xs">
          Por conexiones: los inversores reciben hasta {numero(d.admitidos ?? 0, 0)} paneles en total y hay {numero(d.paneles, 0)}.
        </p>
      )}
      {!alcanzan && porQue === "conexiones" && d.admiteModelo && (
        <p className="mt-2 text-xs">
          Por conexiones: cada inversor recibe hasta {numero(d.admiteModelo, 0)} paneles
          {d.desglose ? ` (${d.desglose.entradas} entradas × ${d.desglose.cadenas} cadenas × ${d.desglose.paneles} paneles)` : ""} y hay{" "}
          {numero(d.paneles, 0)}: {numero(d.paneles, 0)} ÷ {numero(d.admiteModelo, 0)} = {numero(d.paneles / d.admiteModelo, 1)}, se
          redondea a {d.sugeridos}.
        </p>
      )}
      {nota && <div className="mt-2 text-xs">{nota}</div>}
      <p className="mt-2 text-xs opacity-80">Es una referencia: los inversores los define la ingeniería del proyecto.</p>
      {accion}
    </div>
  );
}
