/**
 * Montos con el formato de Ecuador, igual que en la proforma: "$ 6.264,00".
 * Lo usan el historial y el detalle de la cotización.
 */

const formatoNumero = new Intl.NumberFormat("es-EC", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "$ 6.264,00", o "—" si no hay valor. */
export function formatoMoneda(valor: string | number | null, siVacio = "—"): string {
  return valor === null ? siVacio : `$ ${formatoNumero.format(Number(valor))}`;
}

const formatoEntero = new Intl.NumberFormat("es-EC", { maximumFractionDigits: 0 });

/** Cantidades con punto de miles: "1.044". */
export function formatoCantidad(valor: number): string {
  return formatoEntero.format(valor);
}
