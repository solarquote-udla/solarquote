/**
 * Leyenda de qué bloques van a cada inversor, con el color del inversor en
 * el Paso 2 (revisión del 7 de diciembre, como en FusionSolar). La usan el
 * plano y el mapa del Paso 3.
 */
import { colorInversor } from "@/utils/inversores";

export interface InversorLeyenda {
  /** 1 = Inversor 1 */
  numero: number;
  bloques: number;
  paneles: number;
}

/** En la leyenda caben pocos: con muchos inversores se resume. */
const MAX_LEYENDA = 6;

const numero = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 0 });

export function LeyendaInversores({ inversores }: { inversores: InversorLeyenda[] }) {
  return (
    <>
      {inversores.slice(0, MAX_LEYENDA).map((inv) => (
        <span key={inv.numero} className="flex items-center gap-1.5">
          <span className={`inline-block h-3 w-3 rounded-sm ${colorInversor(inv.numero - 1).muestra}`} aria-hidden="true" />
          Inversor {inv.numero} · {inv.bloques} bloque{inv.bloques === 1 ? "" : "s"} · {numero.format(inv.paneles)} paneles
        </span>
      ))}
      {inversores.length > MAX_LEYENDA && <span>+{inversores.length - MAX_LEYENDA} inversores</span>}
    </>
  );
}
