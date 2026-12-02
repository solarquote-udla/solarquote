/**
 * Aviso de bloques que no siguen la regla del ancho de HEXtructure:
 * un bloque compacto tiene A = 3 × L, contado en paneles (Santi, 17 de
 * noviembre). Es una recomendación antisísmica: avisa, no bloquea.
 *
 * Lo usan el Paso 3, la confirmación y la confirmación del boceto.
 */
import type { ReactNode } from "react";

const numero = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 0 });

interface Props {
  /** Letra del tipo de bloque (A, B, C…). */
  tipo: string;
  repeticiones: number;
  /** Paneles a lo largo (L) y filas (A) del bloque. */
  largo: number;
  ancho: number;
  /** Tolerancia de la proporción, como fracción (0,2 = 20 %). */
  tolerancia: number;
  /** Qué puede hacer el usuario: "editarlos", "ajustarlos en el Paso 3"… */
  accion: string;
  children?: ReactNode;
}

export function AvisoNoCompacto({ tipo, repeticiones, largo, ancho, tolerancia, accion, children }: Props) {
  const varios = repeticiones !== 1;
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">{varios ? `Bloques ${tipo}: no compactos` : `Bloque ${tipo}: no compacto`}</p>
      <p className="mt-1 text-xs">
        {repeticiones} bloque{varios ? "s" : ""} de {largo} × {ancho}. Un bloque compacto tiene A = 3 × L: aquí {largo} ×{" "}
        {3 * largo} (±{numero.format(tolerancia * 100)} %). Es la recomendación antisísmica de HEXtructure: puedes {accion} o
        confirmar{varios ? "los" : "lo"} así.
      </p>
      {children}
    </div>
  );
}
