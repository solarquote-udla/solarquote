/**
 * Enviar la proforma en PDF al cliente, por correo o por WhatsApp
 * (revisión con Anita del 16 de diciembre; backend en los PR #181 y #182).
 *
 * El correo lo manda el servidor con el PDF adjunto. WhatsApp no deja
 * adjuntar desde un enlace wa.me, así que el mensaje lleva un enlace
 * privado de descarga que vence con la proforma. Los dos sirven para
 * reenviarla. El primer envío marca la cotización como enviada, y desde
 * ahí ya no se corrige: por eso se avisa antes.
 */
import { useEffect, useRef, useState } from "react";

import { useAccionUnica } from "@/hooks/useAccionUnica";
import { mensajeDeError } from "@/services/api";
import { enviarProformaPorCorreo, prepararEnvioWhatsapp } from "@/services/cotizaciones";
import type { CotizacionDetalle } from "@/types/api";
import { bordeCampo } from "@/utils/campo";
import { cerrarFrase, fechaHora } from "@/utils/fechas";
import { errorCorreo, telefonoWhatsapp } from "@/utils/proforma";

const BOTON =
  "rounded-md border border-acero-300 px-4 py-2 text-center text-sm text-acero-700 hover:bg-acero-100 disabled:cursor-not-allowed disabled:opacity-50";

type Medio = "correo" | "whatsapp";

interface Props {
  cotizacion: CotizacionDetalle;
  /** Mientras se edita la cotización no se envía */
  deshabilitado?: boolean;
  onEnviada: (cotizacion: CotizacionDetalle, aviso: string) => void;
}

export function EnvioProforma({ cotizacion, deshabilitado = false, onEnviada }: Props) {
  const [medio, setMedio] = useState<Medio | null>(null);

  return (
    <>
      <div className="flex justify-end gap-2">
        <button type="button" className={BOTON} disabled={deshabilitado} onClick={() => setMedio("correo")}>
          Enviar por correo
        </button>
        <button type="button" className={BOTON} disabled={deshabilitado} onClick={() => setMedio("whatsapp")}>
          Enviar por WhatsApp
        </button>
      </div>
      {medio && (
        <DialogoEnvio
          medio={medio}
          cotizacion={cotizacion}
          onCerrar={() => setMedio(null)}
          onEnviada={(actualizada, aviso) => {
            setMedio(null);
            onEnviada(actualizada, aviso);
          }}
        />
      )}
    </>
  );
}

interface PropsDialogo {
  medio: Medio;
  cotizacion: CotizacionDetalle;
  onCerrar: () => void;
  onEnviada: (cotizacion: CotizacionDetalle, aviso: string) => void;
}

function DialogoEnvio({ medio, cotizacion, onCerrar, onEnviada }: PropsDialogo) {
  const [correo, setCorreo] = useState(cotizacion.cliente_email ?? "");
  const [tocado, setTocado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unaVez = useAccionUnica();
  const cancelar = useRef<HTMLButtonElement>(null);
  const primerEnvio = !cotizacion.enviada_at;
  const telefono = telefonoWhatsapp(cotizacion.cliente_telefono);
  const errorDelCorreo = medio === "correo" ? errorCorreo(correo) : null;

  useEffect(() => {
    if (medio === "whatsapp") cancelar.current?.focus();
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !enviando) onCerrar();
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
  }, [medio, enviando, onCerrar]);

  async function enviarCorreo() {
    setTocado(true);
    if (errorDelCorreo) return;
    setEnviando(true);
    setError(null);
    const para = correo.trim();
    try {
      // Si es el mismo del cliente no se manda: así el backend usa el registrado
      const actualizada = await enviarProformaPorCorreo(cotizacion.id, para === cotizacion.cliente_email ? undefined : para);
      onEnviada(actualizada, `Proforma enviada en PDF a ${para}.`);
    } catch (e) {
      setError(mensajeDeError(e, "No se pudo enviar el correo"));
      setEnviando(false);
    }
  }

  /**
   * La pestaña se abre vacía en el mismo clic (si no, el navegador la
   * bloquea) y se lleva a WhatsApp cuando el servidor arma el enlace. Si
   * falla, se cierra y el error queda en el diálogo.
   */
  async function enviarWhatsapp() {
    setEnviando(true);
    setError(null);
    const ventana = window.open("", "_blank");
    try {
      const envio = await prepararEnvioWhatsapp(cotizacion.id);
      if (ventana) {
        ventana.opener = null;
        ventana.location.href = envio.whatsapp_url;
      } else {
        window.open(envio.whatsapp_url, "_blank", "noreferrer");
      }
      onEnviada(envio.cotizacion, cerrarFrase(`Se abrió WhatsApp con el enlace de la proforma. Funciona hasta el ${fechaHora(envio.vence)}`));
    } catch (e) {
      ventana?.close();
      setError(mensajeDeError(e, "No se pudo preparar el envío por WhatsApp"));
      setEnviando(false);
    }
  }

  const titulo = medio === "correo" ? "Enviar la proforma por correo" : "Enviar la proforma por WhatsApp";

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-acero-900/50 p-4" onClick={enviando ? undefined : onCerrar}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="w-full max-w-md rounded-md border border-acero-300 bg-superficie p-5 text-left"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="text-base font-semibold text-acero-900">{titulo}</h2>

        {medio === "correo" ? (
          <>
            <p className="mt-2 text-sm text-acero-600">Se envía desde el sistema con el PDF adjunto.</p>
            <label className="mt-3 block text-xs font-medium text-acero-600">
              Correo del cliente
              <input
                type="email"
                autoFocus
                className={`mt-1 w-full rounded-md border bg-acero-50 px-3 py-2 text-sm text-acero-900 focus:outline-none focus:ring-1 ${bordeCampo(tocado ? (errorDelCorreo ?? undefined) : undefined)}`}
                value={correo}
                disabled={enviando}
                onChange={(e) => setCorreo(e.target.value)}
                onBlur={() => setTocado(true)}
              />
            </label>
            {tocado && errorDelCorreo && <p className="mt-1 text-xs text-red-600">{errorDelCorreo}</p>}
            {!cotizacion.cliente_email && !tocado && (
              <p className="mt-1 text-xs text-acero-500">El cliente no tiene correo registrado: escribe uno para este envío.</p>
            )}
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-acero-600">
              Se abre WhatsApp con el mensaje y un enlace para descargar el PDF. El enlace funciona mientras la proforma esté vigente.
            </p>
            <p className="mt-2 text-sm text-acero-600">
              {telefono
                ? `Se abre el chat del ${cotizacion.cliente_telefono}.`
                : "No se reconoce el número del cliente: WhatsApp te va a pedir que elijas el chat."}
            </p>
          </>
        )}

        {primerEnvio && <p className="mt-3 text-sm font-medium text-acero-800">Después de enviarla ya no se puede corregir.</p>}
        {error && (
          <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end gap-2">
          <button
            ref={cancelar}
            type="button"
            onClick={onCerrar}
            disabled={enviando}
            className="rounded-md border border-acero-300 px-3 py-1.5 text-sm text-acero-700 hover:bg-acero-100 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={enviando}
            onClick={() => void unaVez("enviar", medio === "correo" ? enviarCorreo : enviarWhatsapp)}
            className="rounded-md bg-solar-500 px-3 py-1.5 text-sm font-semibold text-acero-50 hover:bg-solar-600 disabled:opacity-50"
          >
            {enviando ? "Enviando…" : medio === "correo" ? "Enviar correo" : "Abrir WhatsApp"}
          </button>
        </div>
      </div>
    </div>
  );
}
