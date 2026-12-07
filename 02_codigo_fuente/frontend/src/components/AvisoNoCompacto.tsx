/**
 * Aviso de bloques que no son compactos. HEXtructure recomienda A = 3 × L,
 * contado en paneles, por resistencia a sismos (Santi, 17 de noviembre),
 * pero algunos clientes piden otra medida: el aviso informa, no bloquea.
 * Qué tan cerca de 3 × L cuenta como compacto lo decide el backend
 * (10 × 28 es compacto); aquí no se muestra ese margen.
 *
 * Lo usan el Paso 3, la confirmación y la confirmación del boceto.
 */
import type { ReactNode } from "react";

interface Props {
  /** Letra del tipo de bloque (A, B, C…). */
  tipo: string;
  repeticiones: number;
  /** Paneles a lo largo (L) y filas (A) del bloque. */
  largo: number;
  ancho: number;
  children?: ReactNode;
}

export function AvisoNoCompacto({ tipo, repeticiones, largo, ancho, children }: Props) {
  const varios = repeticiones !== 1;
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
      <p className="font-semibold">
        {varios ? `${repeticiones} bloques ${tipo} (${largo} × ${ancho}): no compactos` : `Bloque ${tipo} (${largo} × ${ancho}): no compacto`}
      </p>
      <p className="mt-1 text-xs">
        HEXtructure recomienda A = 3 × L (aquí {largo} × {3 * largo}) por resistencia a sismos. Si el cliente lo pide así, se
        puede cotizar igual.
      </p>
      {children}
    </div>
  );
}
