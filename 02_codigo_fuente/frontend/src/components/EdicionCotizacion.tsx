/**
 * Corregir una cotización ya emitida, mientras no se haya enviado al
 * cliente (pedido de Joseph del 7 de diciembre; backend en el #140):
 * condiciones (con la logística), la cantidad de cada material, agregar
 * materiales del catálogo y quitarlos. Desde la revisión con Anita del 13
 * de diciembre también se quitan los de la fórmula; solo la logística se
 * queda, porque su monto va en las condiciones. Si se corrige una
 * cantidad de la fórmula, la original se muestra como "El sistema
 * calculó 348" (revisión del 16 de diciembre: "fórmula" no se entendía).
 *
 * El precio unitario también se corrige, solo para esta cotización (Santi,
 * 15 de diciembre: el catálogo es la base y en cada proforma se ajusta).
 *
 * Los cambios se juntan en pantalla y se mandan al guardar; el backend
 * recalcula subtotal, IVA, total y precio por Wp en cada paso.
 */
import { useEffect, useMemo, useState } from "react";

import { FormularioCondiciones } from "@/components/FormularioCondiciones";
import { useAccionUnica } from "@/hooks/useAccionUnica";
import { mensajeDeError } from "@/services/api";
import {
  agregarMaterialCotizacion,
  editarCantidadMaterial,
  editarCondicionesCotizacion,
  editarPrecioMaterial,
  obtenerCotizacion,
  quitarMaterialCotizacion,
} from "@/services/cotizaciones";
import { listarMateriales } from "@/services/materiales";
import type { CondicionesProforma, CotizacionDetalle, Material } from "@/types/api";
import { bordeCampo } from "@/utils/campo";
import { aCondiciones, erroresCondiciones, type FormularioCondiciones as Formulario } from "@/utils/condiciones";
import { formatoCantidad, formatoMoneda } from "@/utils/dinero";

/** Igual que MAXIMO_CANTIDAD_MATERIAL del backend. */
const CANTIDAD_MAXIMA = 1_000_000;
const CODIGO_LOGISTICA = "LOG";
/** Igual que PRECIO_UNITARIO_MAXIMO del backend. */
const PRECIO_MAXIMO = 10_000;

const CELDA = "w-24 rounded border bg-acero-50 px-2 py-1 text-right text-sm text-acero-900 focus:outline-none focus:ring-1";
const BOTON_SECUNDARIO = "rounded-md border border-acero-300 px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100 disabled:opacity-50";

const texto = (v: number | string | null | undefined) => (v == null ? "" : String(Number(v)));

function desdeCotizacion(c: CotizacionDetalle): Formulario {
  const log = c.materiales.find((m) => m.codigo === CODIGO_LOGISTICA);
  return {
    plazo: texto(c.plazo_dias),
    validez: texto(c.validez_dias),
    garantia: texto(c.garantia_anios),
    logistica: log ? texto(log.precio_unitario) : "0",
    pagos: (c.pagos ?? []).map((t) => ({ nombre: t.nombre, porcentaje: texto(t.porcentaje) })),
  };
}

/** Error de una cantidad escrita, o null si está bien. */
function errorCantidad(valor: string): string | null {
  const n = Number(valor.trim());
  if (valor.trim() === "" || !Number.isInteger(n) || n < 1) return "Entero mayor que 0.";
  if (n > CANTIDAD_MAXIMA) return `Máximo ${CANTIDAD_MAXIMA.toLocaleString("es-EC")}.`;
  return null;
}

/** Precio escrito, con coma o punto. NaN si no es un número. */
const aPrecio = (valor: string) => (valor.trim() === "" ? NaN : Number(valor.trim().replace(",", ".")));

/** Error de un precio escrito, o null si está bien. */
function errorPrecio(valor: string): string | null {
  const n = aPrecio(valor);
  if (!Number.isFinite(n) || n <= 0) return "Número mayor que 0.";
  if (n > PRECIO_MAXIMO) return `Máximo ${formatoMoneda(PRECIO_MAXIMO)}.`;
  if (Math.abs(Math.round(n * 100) - n * 100) > 1e-6) return "Dos decimales como máximo.";
  return null;
}

/** Subtotal de la línea mientras se escribe; null si algo no es válido. */
function subtotalLinea(cantidad: string, precio: string): number | null {
  if (errorCantidad(cantidad) !== null || errorPrecio(precio) !== null) return null;
  return Number(cantidad.trim()) * aPrecio(precio);
}

interface Props {
  cotizacion: CotizacionDetalle;
  /** Detalle después de guardar (o el actual, si algo falló a medio camino) */
  onTerminar: (cotizacion: CotizacionDetalle, error?: string) => void;
  onCancelar: () => void;
}

export function EdicionCotizacion({ cotizacion, onTerminar, onCancelar }: Props) {
  const original = useMemo(() => desdeCotizacion(cotizacion), [cotizacion]);
  const [formulario, setFormulario] = useState<Formulario>(original);
  const [cantidades, setCantidades] = useState<Record<number, string>>(() =>
    Object.fromEntries(cotizacion.materiales.map((m) => [m.material_id, String(m.cantidad)])),
  );
  const [precios, setPrecios] = useState<Record<number, string>>(() =>
    Object.fromEntries(cotizacion.materiales.map((m) => [m.material_id, texto(m.precio_unitario)])),
  );
  const [quitados, setQuitados] = useState<Set<number>>(new Set());
  const [nuevos, setNuevos] = useState<{ material: Material; cantidad: string; precio: string }[]>([]);
  const [catalogo, setCatalogo] = useState<Material[]>([]);
  const [elegido, setElegido] = useState("");
  const [cantidadNueva, setCantidadNueva] = useState("1");
  const [guardando, setGuardando] = useState(false);
  const unaVez = useAccionUnica();

  useEffect(() => {
    let cancelado = false;
    // Sin permiso de materiales no hay lista: se puede corregir igual, sin agregar
    listarMateriales()
      .then((lista) => {
        if (!cancelado) setCatalogo(lista);
      })
      .catch(() => undefined);
    return () => {
      cancelado = true;
    };
  }, []);

  const tieneLogistica = cotizacion.materiales.some((m) => m.codigo === CODIGO_LOGISTICA);
  const visibles = cotizacion.materiales.filter((m) => !quitados.has(m.material_id));
  // Uno quitado se puede volver a agregar: al guardar se quita primero y se agrega después
  const enCotizacion = new Set([...visibles.map((m) => m.material_id), ...nuevos.map((n) => n.material.id)]);
  // La propuesta no puede quedarse sin materiales (la logística no cuenta)
  const materialesQueQuedan = visibles.filter((m) => m.codigo !== CODIGO_LOGISTICA).length + nuevos.length;
  const puedeQuitar = materialesQueQuedan > 1;
  const disponibles = catalogo.filter(
    (m) => m.activo && m.precio_vigente !== null && m.codigo !== CODIGO_LOGISTICA && !enCotizacion.has(m.id),
  );

  // Solo lo que cambió de las condiciones; si nada cambió, no se valida ni se manda
  const cambiosCondiciones = useMemo((): Partial<CondicionesProforma> => {
    if (JSON.stringify(formulario) === JSON.stringify(original)) return {};
    const errores = erroresCondiciones(formulario);
    if (Object.keys(errores).length > 0) return {};
    const nuevas = aCondiciones(formulario);
    const viejas = Object.keys(erroresCondiciones(original)).length === 0 ? aCondiciones(original) : null;
    const diff: Partial<CondicionesProforma> = {};
    if (nuevas.plazo_dias !== viejas?.plazo_dias) diff.plazo_dias = nuevas.plazo_dias;
    if (nuevas.validez_dias !== viejas?.validez_dias) diff.validez_dias = nuevas.validez_dias;
    if (nuevas.garantia_anios !== viejas?.garantia_anios) diff.garantia_anios = nuevas.garantia_anios;
    if (JSON.stringify(nuevas.pagos) !== JSON.stringify(viejas?.pagos)) diff.pagos = nuevas.pagos;
    if (tieneLogistica && nuevas.logistica_monto !== viejas?.logistica_monto) diff.logistica_monto = nuevas.logistica_monto;
    return diff;
  }, [formulario, original, tieneLogistica]);

  const condicionesCambiaron = JSON.stringify(formulario) !== JSON.stringify(original);
  const erroresForm = condicionesCambiaron ? erroresCondiciones(formulario) : {};
  const erroresCantidad = Object.fromEntries(
    [
      ...cotizacion.materiales.filter((m) => !quitados.has(m.material_id)).map((m) => [m.material_id, errorCantidad(cantidades[m.material_id] ?? "")]),
      ...nuevos.map((n) => [n.material.id, errorCantidad(n.cantidad)]),
    ].filter(([, e]) => e !== null),
  ) as Record<number, string>;
  const erroresPrecio = Object.fromEntries(
    [
      ...visibles.filter((m) => m.codigo !== CODIGO_LOGISTICA).map((m) => [m.material_id, errorPrecio(precios[m.material_id] ?? "")]),
      ...nuevos.map((n) => [n.material.id, errorPrecio(n.precio)]),
    ].filter(([, e]) => e !== null),
  ) as Record<number, string>;
  const hayErrores =
    Object.keys(erroresForm).length > 0 || Object.keys(erroresCantidad).length > 0 || Object.keys(erroresPrecio).length > 0;

  const cantidadesCambiadas = cotizacion.materiales.filter(
    (m) => !quitados.has(m.material_id) && Number(cantidades[m.material_id]) !== m.cantidad,
  );
  const preciosCambiados = visibles.filter(
    (m) => m.codigo !== CODIGO_LOGISTICA && aPrecio(precios[m.material_id] ?? "") !== Number(m.precio_unitario),
  );
  const hayCambios =
    Object.keys(cambiosCondiciones).length > 0 ||
    cantidadesCambiadas.length > 0 ||
    preciosCambiados.length > 0 ||
    quitados.size > 0 ||
    nuevos.length > 0;

  function agregar() {
    const material = disponibles.find((m) => String(m.id) === elegido);
    if (!material) return;
    setNuevos((lista) => [...lista, { material, cantidad: cantidadNueva, precio: texto(material.precio_vigente) }]);
    setElegido("");
    setCantidadNueva("1");
  }

  async function guardar() {
    setGuardando(true);
    let actual = cotizacion;
    try {
      for (const id of quitados) actual = await quitarMaterialCotizacion(cotizacion.id, id);
      for (const n of nuevos) {
        actual = await agregarMaterialCotizacion(cotizacion.id, n.material.id, Number(n.cantidad));
        // Entra al precio del catálogo; si se cambió en pantalla, se corrige enseguida
        if (aPrecio(n.precio) !== Number(n.material.precio_vigente)) {
          actual = await editarPrecioMaterial(cotizacion.id, n.material.id, aPrecio(n.precio));
        }
      }
      for (const m of cantidadesCambiadas) actual = await editarCantidadMaterial(cotizacion.id, m.material_id, Number(cantidades[m.material_id]));
      for (const m of preciosCambiados) actual = await editarPrecioMaterial(cotizacion.id, m.material_id, aPrecio(precios[m.material_id]));
      if (Object.keys(cambiosCondiciones).length > 0) actual = await editarCondicionesCotizacion(cotizacion.id, cambiosCondiciones);
      onTerminar(actual);
    } catch (e) {
      // Lo que alcanzó a guardarse queda guardado: se muestra la cotización como quedó
      const mensaje = mensajeDeError(e, "No se pudieron guardar todos los cambios");
      try {
        actual = await obtenerCotizacion(cotizacion.id);
      } catch {
        // se queda con la última respuesta
      }
      onTerminar(actual, mensaje);
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="mt-4 space-y-4" aria-label="Editar cotización">
      <FormularioCondiciones
        estado={{
          formulario,
          setFormulario,
          errores: erroresForm,
          errorCarga: false,
          condiciones: undefined,
          // Sin línea LOG el backend rechaza el monto: no se ofrece el campo
          sinLogistica: !tieneLogistica,
        }}
        deshabilitado={guardando}
      />

      <section className="overflow-hidden rounded-md border border-acero-200 bg-superficie">
        <h2 className="border-b border-acero-200 bg-acero-50 px-5 py-3 text-sm font-semibold text-acero-900">Materiales</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wide text-acero-500">
            <tr>
              <th className="px-4 py-1.5 font-medium">Código</th>
              <th className="px-4 py-1.5 font-medium">Material</th>
              <th className="px-4 py-1.5 text-right font-medium">Cantidad</th>
              <th className="px-4 py-1.5 text-right font-medium">Precio unitario</th>
              <th className="px-4 py-1.5 text-right font-medium">Subtotal</th>
              <th className="px-4 py-1.5" />
            </tr>
          </thead>
          <tbody className="divide-y divide-acero-100">
            {visibles.map((m) => {
              const logistica = m.codigo === CODIGO_LOGISTICA;
              const aMano = m.cantidad_calculada === null;
              const error = erroresCantidad[m.material_id];
              const errorDePrecio = erroresPrecio[m.material_id];
              const precioCambiado = !logistica && aPrecio(precios[m.material_id] ?? "") !== Number(m.precio_unitario);
              // La logística sigue al monto que se escribe en las condiciones
              const montoLogistica = aPrecio(formulario.logistica);
              const subtotal = logistica
                ? Number.isFinite(montoLogistica) && montoLogistica >= 0
                  ? m.cantidad * montoLogistica
                  : null
                : subtotalLinea(cantidades[m.material_id] ?? "", precios[m.material_id] ?? "");
              return (
                <tr key={m.material_id} className="align-top">
                  <td className="px-4 py-1.5 font-mono text-xs text-acero-500">{m.codigo}</td>
                  <td className="px-4 py-1.5 text-acero-700">
                    {m.nombre}
                    {aMano && <span className="ml-2 text-xs text-acero-400">agregado a mano</span>}
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    {logistica ? (
                      <span className="text-acero-700">{m.cantidad}</span>
                    ) : (
                      <input
                        aria-label={`Cantidad de ${m.codigo}`}
                        inputMode="numeric"
                        className={`${CELDA} ${bordeCampo(error ?? undefined)}`}
                        value={cantidades[m.material_id] ?? ""}
                        disabled={guardando}
                        onChange={(e) => setCantidades((c) => ({ ...c, [m.material_id]: e.target.value }))}
                      />
                    )}
                    {m.cantidad_calculada != null && Number(cantidades[m.material_id]) !== m.cantidad_calculada && (
                      <p className="mt-0.5 text-xs text-acero-400">El sistema calculó {formatoCantidad(m.cantidad_calculada)}</p>
                    )}
                    {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
                  </td>
                  <td className="px-4 py-1.5 text-right text-acero-700">
                    {logistica ? (
                      <span className="text-xs text-acero-500">Se cambia en Condiciones, campo Logística</span>
                    ) : (
                      <>
                        <input
                          aria-label={`Precio unitario de ${m.codigo}`}
                          inputMode="decimal"
                          className={`${CELDA} ${bordeCampo(errorDePrecio ?? undefined)}`}
                          value={precios[m.material_id] ?? ""}
                          disabled={guardando}
                          onChange={(e) => setPrecios((p) => ({ ...p, [m.material_id]: e.target.value }))}
                        />
                        {precioCambiado && !errorDePrecio && (
                          <p className="mt-0.5 text-xs text-acero-400">Antes {formatoMoneda(m.precio_unitario)}</p>
                        )}
                        {errorDePrecio && <p className="mt-0.5 text-xs text-red-600">{errorDePrecio}</p>}
                      </>
                    )}
                  </td>
                  <td className="px-4 py-1.5 text-right font-medium text-acero-800">{formatoMoneda(subtotal)}</td>
                  <td className="px-4 py-1.5 text-right">
                    {!logistica && (
                      <button
                        type="button"
                        aria-label={`Quitar ${m.codigo}`}
                        title={puedeQuitar ? undefined : "La propuesta tiene que quedar con al menos un material."}
                        className="text-xs text-acero-500 hover:text-red-600 disabled:opacity-40 disabled:hover:text-acero-500"
                        onClick={() => setQuitados((q) => new Set(q).add(m.material_id))}
                        disabled={guardando || !puedeQuitar}
                      >
                        Quitar
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {nuevos.map((n, i) => {
              const error = erroresCantidad[n.material.id];
              const errorDePrecio = erroresPrecio[n.material.id];
              return (
                <tr key={`nuevo-${n.material.id}`} className="align-top">
                  <td className="px-4 py-1.5 font-mono text-xs text-acero-500">{n.material.codigo}</td>
                  <td className="px-4 py-1.5 text-acero-700">
                    {n.material.nombre}
                    <span className="ml-2 text-xs text-solar-700">nuevo</span>
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    <input
                      aria-label={`Cantidad de ${n.material.codigo}`}
                      inputMode="numeric"
                      className={`${CELDA} ${bordeCampo(error ?? undefined)}`}
                      value={n.cantidad}
                      disabled={guardando}
                      onChange={(e) => setNuevos((lista) => lista.map((x, k) => (k === i ? { ...x, cantidad: e.target.value } : x)))}
                    />
                    {error && <p className="mt-0.5 text-xs text-red-600">{error}</p>}
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    <input
                      aria-label={`Precio unitario de ${n.material.codigo}`}
                      inputMode="decimal"
                      className={`${CELDA} ${bordeCampo(errorDePrecio ?? undefined)}`}
                      value={n.precio}
                      disabled={guardando}
                      onChange={(e) => setNuevos((lista) => lista.map((x, k) => (k === i ? { ...x, precio: e.target.value } : x)))}
                    />
                    {errorDePrecio && <p className="mt-0.5 text-xs text-red-600">{errorDePrecio}</p>}
                  </td>
                  <td className="px-4 py-1.5 text-right font-medium text-acero-800">
                    {formatoMoneda(subtotalLinea(n.cantidad, n.precio))}
                  </td>
                  <td className="px-4 py-1.5 text-right">
                    <button
                      type="button"
                      aria-label={`Quitar ${n.material.codigo}`}
                      className="text-xs text-acero-500 hover:text-red-600 disabled:opacity-40"
                      onClick={() => setNuevos((lista) => lista.filter((_, k) => k !== i))}
                      disabled={guardando || !puedeQuitar}
                    >
                      Quitar
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {disponibles.length > 0 && (
          <div className="flex flex-wrap items-end gap-2 border-t border-acero-200 px-5 py-3">
            <label className="text-xs font-medium text-acero-600">
              Agregar material
              <select
                className="mt-1 block w-64 rounded-md border border-acero-300 bg-acero-50 px-3 py-2 text-sm text-acero-900"
                value={elegido}
                disabled={guardando}
                onChange={(e) => setElegido(e.target.value)}
              >
                <option value="">Elige del catálogo</option>
                {disponibles.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.codigo} · {m.nombre} · {formatoMoneda(m.precio_vigente)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-acero-600">
              Cantidad
              <input
                className={`mt-1 block ${CELDA} border-acero-300`}
                inputMode="numeric"
                value={cantidadNueva}
                disabled={guardando}
                onChange={(e) => setCantidadNueva(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="rounded-md border border-solar-500 px-3 py-2 text-sm font-semibold text-solar-700 hover:bg-solar-50 disabled:opacity-50"
              disabled={guardando || elegido === "" || errorCantidad(cantidadNueva) !== null}
              onClick={agregar}
            >
              + Agregar
            </button>
          </div>
        )}
      </section>

      <div className="flex justify-end gap-2">
        <button type="button" className={BOTON_SECUNDARIO} onClick={onCancelar} disabled={guardando}>
          Cancelar
        </button>
        <button
          type="button"
          className="rounded-md bg-solar-500 px-3 py-1.5 text-sm font-semibold text-acero-50 hover:bg-solar-600 disabled:cursor-not-allowed disabled:opacity-50"
          disabled={guardando || hayErrores || !hayCambios}
          onClick={() => void unaVez("guardar-cotizacion", guardar)}
        >
          {guardando ? "Guardando…" : "Guardar cambios"}
        </button>
      </div>
    </div>
  );
}
